const { expect } = require('chai');
const { ethers } = require('hardhat');

describe('ProcurementOrder', function () {
  async function deployFixture() {
    const [admin, buyer, seller, operator, stranger] = await ethers.getSigners();

    const MockFeed = await ethers.getContractFactory('MockV3Aggregator');
    const feed = await MockFeed.deploy(8, 2000e8);

    const Contract = await ethers.getContractFactory('ProcurementOrder');
    const contract = await Contract.deploy(admin.address, feed.target);

    const OPERATOR_ROLE = await contract.OPERATOR_ROLE();
    await contract.connect(admin).grantRole(OPERATOR_ROLE, operator.address);

    return { contract, admin, buyer, seller, operator, stranger };
  }

  it('creates order and stores mapping', async () => {
    const { contract, buyer, seller } = await deployFixture();
    const externalId = ethers.id('order-1');

    const tx = await contract.connect(buyer).createOrder(seller.address, externalId, {
      value: ethers.parseEther('0.01')
    });

    await expect(tx).to.emit(contract, 'OrderCreated');

    const order = await contract.orders(1);
    expect(order.buyer).to.equal(buyer.address);
    expect(order.seller).to.equal(seller.address);
    expect(order.status).to.equal(1);

    const mapped = await contract.externalToInternal(externalId);
    expect(mapped).to.equal(1);
  });

  it('reverts duplicate external order id', async () => {
    const { contract, buyer, seller } = await deployFixture();
    const externalId = ethers.id('order-dup');

    await contract.connect(buyer).createOrder(seller.address, externalId, {
      value: ethers.parseEther('0.01')
    });

    await expect(
      contract.connect(buyer).createOrder(seller.address, externalId, {
        value: ethers.parseEther('0.01')
      })
    ).to.be.revertedWithCustomError(contract, 'DuplicateExternalOrderId');
  });

  it('reverts low escrow amount using oracle floor', async () => {
    const { contract, buyer, seller } = await deployFixture();
    const externalId = ethers.id('order-low');

    await expect(
      contract.connect(buyer).createOrder(seller.address, externalId, {
        value: ethers.parseEther('0.0001')
      })
    ).to.be.revertedWithCustomError(contract, 'InvalidAmount');
  });

  it('buyer confirms delivery and seller receives funds', async () => {
    const { contract, buyer, seller } = await deployFixture();
    const externalId = ethers.id('order-deliver');

    await contract.connect(buyer).createOrder(seller.address, externalId, {
      value: ethers.parseEther('0.01')
    });

    const before = await ethers.provider.getBalance(seller.address);

    const tx = await contract.connect(buyer).confirmDelivery(1);
    await expect(tx).to.emit(contract, 'DeliveryConfirmed');

    const after = await ethers.provider.getBalance(seller.address);
    expect(after).to.be.gt(before);

    const order = await contract.orders(1);
    expect(order.status).to.equal(2);
    expect(order.amount).to.equal(0);
  });

  it('operator confirms delivery', async () => {
    const { contract, buyer, seller, operator } = await deployFixture();
    const externalId = ethers.id('order-op-confirm');

    await contract.connect(buyer).createOrder(seller.address, externalId, {
      value: ethers.parseEther('0.01')
    });

    await expect(contract.connect(operator).confirmDelivery(1)).to.emit(contract, 'DeliveryConfirmed');
  });

  it('rejects unauthorized delivery confirmation', async () => {
    const { contract, buyer, seller, stranger } = await deployFixture();
    const externalId = ethers.id('order-bad-confirm');

    await contract.connect(buyer).createOrder(seller.address, externalId, {
      value: ethers.parseEther('0.01')
    });

    await expect(contract.connect(stranger).confirmDelivery(1)).to.be.revertedWithCustomError(contract, 'Unauthorized');
  });

  it('cancel refunds buyer', async () => {
    const { contract, buyer, seller } = await deployFixture();
    const externalId = ethers.id('order-cancel');

    await contract.connect(buyer).createOrder(seller.address, externalId, {
      value: ethers.parseEther('0.02')
    });

    const before = await ethers.provider.getBalance(buyer.address);
    const tx = await contract.connect(buyer).cancelOrder(1);
    const receipt = await tx.wait();

    await expect(tx).to.emit(contract, 'Refunded');

    const gasSpent = receipt.gasUsed * receipt.gasPrice;
    const after = await ethers.provider.getBalance(buyer.address);

    expect(after + gasSpent).to.be.closeTo(before + ethers.parseEther('0.02'), ethers.parseEther('0.0005'));

    const order = await contract.orders(1);
    expect(order.status).to.equal(4);
  });

  it('pause blocks create and unpause restores', async () => {
    const { contract, admin, buyer, seller } = await deployFixture();

    await contract.connect(admin).pause();

    await expect(
      contract.connect(buyer).createOrder(seller.address, ethers.id('paused-1'), {
        value: ethers.parseEther('0.01')
      })
    ).to.be.revertedWithCustomError(contract, 'EnforcedPause');

    await contract.connect(admin).unpause();

    await expect(
      contract.connect(buyer).createOrder(seller.address, ethers.id('paused-2'), {
        value: ethers.parseEther('0.01')
      })
    ).to.emit(contract, 'OrderCreated');
  });

  it('admin updates minimum escrow', async () => {
    const { contract, admin } = await deployFixture();

    await expect(contract.connect(admin).setMinEscrowUsd(20e8)).to.emit(contract, 'MinEscrowUsdUpdated');

    expect(await contract.minEscrowUsd()).to.equal(20e8);
  });
});
