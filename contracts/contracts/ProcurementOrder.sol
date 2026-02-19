// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@chainlink/contracts/src/v0.8/shared/interfaces/AggregatorV3Interface.sol";

/**
 * @title ProcurementOrder
 * @notice Escrow-based procurement contract for agriculture supply chain orders.
 * @dev Buyers lock ETH in escrow. Seller receives funds after delivery confirmation.
 */
contract ProcurementOrder is AccessControl, ReentrancyGuard, Pausable {
    bytes32 public constant ADMIN_ROLE = keccak256("ADMIN_ROLE");
    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");

    enum OrderStatus {
        NONE,
        CREATED,
        DELIVERED,
        CANCELLED,
        REFUNDED
    }

    struct Order {
        uint256 id;
        address buyer;
        address seller;
        uint256 amount;
        bytes32 externalOrderId;
        uint64 createdAt;
        OrderStatus status;
    }

    AggregatorV3Interface public immutable ethUsdPriceFeed;

    uint256 public nextOrderId;
    uint256 public minEscrowUsd = 10 * 1e8;

    mapping(uint256 => Order) public orders;
    mapping(bytes32 => uint256) public externalToInternal;

    event OrderCreated(
        uint256 indexed orderId,
        address indexed buyer,
        address indexed seller,
        uint256 amount,
        bytes32 externalOrderId
    );
    event DeliveryConfirmed(uint256 indexed orderId, address indexed confirmer);
    event OrderCancelled(uint256 indexed orderId, address indexed canceller);
    event Refunded(uint256 indexed orderId, address indexed buyer, uint256 amount);
    event MinEscrowUsdUpdated(uint256 oldValue, uint256 newValue);

    error InvalidSeller();
    error InvalidAmount();
    error DuplicateExternalOrderId();
    error OrderNotFound();
    error InvalidOrderState();
    error Unauthorized();

    /**
     * @notice Initializes contract roles and chainlink feed address.
     * @param admin Address that receives admin and default admin roles.
     * @param feedAddress Chainlink ETH/USD feed for escrow floor validation.
     */
    constructor(address admin, address feedAddress) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ADMIN_ROLE, admin);
        _grantRole(OPERATOR_ROLE, admin);
        ethUsdPriceFeed = AggregatorV3Interface(feedAddress);
        nextOrderId = 1;
    }

    /**
     * @notice Creates escrow order with ETH deposit.
     * @param seller Seller wallet to receive funds after confirmation.
     * @param externalOrderId UUID hash from off-chain system.
     * @return orderId Internal order id.
     */
    function createOrder(address seller, bytes32 externalOrderId)
        external
        payable
        whenNotPaused
        nonReentrant
        returns (uint256 orderId)
    {
        if (seller == address(0) || seller == msg.sender) revert InvalidSeller();
        if (msg.value == 0) revert InvalidAmount();
        if (externalToInternal[externalOrderId] != 0) revert DuplicateExternalOrderId();

        uint256 usdValue = _ethToUsd(msg.value);
        if (usdValue < minEscrowUsd) revert InvalidAmount();

        orderId = nextOrderId++;

        orders[orderId] = Order({
            id: orderId,
            buyer: msg.sender,
            seller: seller,
            amount: msg.value,
            externalOrderId: externalOrderId,
            createdAt: uint64(block.timestamp),
            status: OrderStatus.CREATED
        });

        externalToInternal[externalOrderId] = orderId;

        emit OrderCreated(orderId, msg.sender, seller, msg.value, externalOrderId);
    }

    /**
     * @notice Confirms delivery and releases escrow to seller.
     * @param orderId Internal order id.
     */
    function confirmDelivery(uint256 orderId) external whenNotPaused nonReentrant {
        Order storage order = orders[orderId];
        if (order.id == 0) revert OrderNotFound();
        if (order.status != OrderStatus.CREATED) revert InvalidOrderState();
        if (msg.sender != order.buyer && !hasRole(OPERATOR_ROLE, msg.sender)) revert Unauthorized();

        uint256 payout = order.amount;
        order.amount = 0;
        order.status = OrderStatus.DELIVERED;

        (bool ok, ) = order.seller.call{value: payout}("");
        require(ok, "Transfer failed");

        emit DeliveryConfirmed(orderId, msg.sender);
    }

    /**
     * @notice Cancels an order before delivery and refunds buyer.
     * @param orderId Internal order id.
     */
    function cancelOrder(uint256 orderId) external whenNotPaused nonReentrant {
        Order storage order = orders[orderId];
        if (order.id == 0) revert OrderNotFound();
        if (order.status != OrderStatus.CREATED) revert InvalidOrderState();

        if (
            msg.sender != order.buyer &&
            msg.sender != order.seller &&
            !hasRole(OPERATOR_ROLE, msg.sender)
        ) {
            revert Unauthorized();
        }

        order.status = OrderStatus.CANCELLED;
        uint256 refundAmount = order.amount;
        order.amount = 0;

        (bool ok, ) = order.buyer.call{value: refundAmount}("");
        require(ok, "Refund failed");

        order.status = OrderStatus.REFUNDED;

        emit OrderCancelled(orderId, msg.sender);
        emit Refunded(orderId, order.buyer, refundAmount);
    }

    /**
     * @notice Pauses write operations.
     */
    function pause() external onlyRole(ADMIN_ROLE) {
        _pause();
    }

    /**
     * @notice Unpauses write operations.
     */
    function unpause() external onlyRole(ADMIN_ROLE) {
        _unpause();
    }

    /**
     * @notice Updates minimum escrow order value in USD feed decimals (1e8).
     * @param newMinEscrowUsd New threshold.
     */
    function setMinEscrowUsd(uint256 newMinEscrowUsd) external onlyRole(ADMIN_ROLE) {
        uint256 old = minEscrowUsd;
        minEscrowUsd = newMinEscrowUsd;
        emit MinEscrowUsdUpdated(old, newMinEscrowUsd);
    }

    /**
     * @notice Converts ETH value to USD using Chainlink feed.
     * @param weiAmount ETH amount in wei.
     * @return usdValue USD amount in feed decimals.
     */
    function previewUsdValue(uint256 weiAmount) external view returns (uint256 usdValue) {
        return _ethToUsd(weiAmount);
    }

    function _ethToUsd(uint256 weiAmount) internal view returns (uint256 usdValue) {
        (, int256 answer, , , ) = ethUsdPriceFeed.latestRoundData();
        require(answer > 0, "Invalid oracle price");
        uint256 price = uint256(answer);
        usdValue = (weiAmount * price) / 1e18;
    }
}
