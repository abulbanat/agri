const express = require('express');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { ethers } = require('ethers');

const { query } = require('../../../common/src/db');
const { publish } = require('../../../common/src/broker');
const { logger, httpLogger } = require('../../../common/src/logger');
const { metricsMiddleware, getMetrics } = require('../../../common/src/metrics');
const {
  port,
  jwtSecret,
  serviceName,
  rpcUrl,
  contractAddress,
  privateKey
} = require('../../../common/src/config');

const app = express();
app.use(express.json());
app.use(httpLogger);
app.use(metricsMiddleware(serviceName));

const abi = [
  'function createOrder(address seller, bytes32 externalOrderId) payable returns (uint256)',
  'function confirmDelivery(uint256 orderId)',
  'function cancelOrder(uint256 orderId)',
  'event OrderCreated(uint256 indexed orderId, address indexed buyer, address indexed seller, uint256 amount, bytes32 externalOrderId)'
];

function auth(requiredRoles = []) {
  return (req, res, next) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.replace('Bearer ', '');
    if (!token) {
      return res.status(401).json({ error: 'missing token' });
    }

    try {
      const claims = jwt.verify(token, jwtSecret);
      if (requiredRoles.length && !requiredRoles.includes(claims.role)) {
        return res.status(403).json({ error: 'forbidden' });
      }
      req.user = claims;
      return next();
    } catch (_err) {
      return res.status(401).json({ error: 'invalid token' });
    }
  };
}

function getContract() {
  if (!rpcUrl || !contractAddress || !privateKey || privateKey === 'replace_me') {
    return null;
  }

  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const wallet = new ethers.Wallet(privateKey, provider);
  return new ethers.Contract(contractAddress, abi, wallet);
}

app.get('/health', (_, res) => {
  res.json({ status: 'ok', service: serviceName });
});

app.get('/metrics', async (_, res) => {
  res.set('Content-Type', 'text/plain');
  res.send(await getMetrics());
});

app.post('/blockchain/escrow/create', auth(['buyer', 'processor', 'admin']), async (req, res) => {
  const { externalOrderId, sellerWallet, amountEth } = req.body;
  if (!externalOrderId || !sellerWallet || !amountEth) {
    return res.status(400).json({ error: 'externalOrderId, sellerWallet, amountEth are required' });
  }

  const integrationId = uuidv4();
  const contract = getContract();

  let txHash = null;
  let chainOrderId = null;
  let status = 'PENDING_ONCHAIN';

  if (contract) {
    const tx = await contract.createOrder(
      sellerWallet,
      ethers.id(externalOrderId),
      { value: ethers.parseEther(String(amountEth)) }
    );
    const receipt = await tx.wait();
    txHash = receipt.hash;
    status = 'ONCHAIN_CREATED';
    const event = receipt.logs
      .map((log) => {
        try {
          return contract.interface.parseLog(log);
        } catch {
          return null;
        }
      })
      .find((parsed) => parsed && parsed.name === 'OrderCreated');
    chainOrderId = event ? Number(event.args.orderId) : null;
  }

  await query(
    `INSERT INTO blockchain_orders (id, external_order_id, seller_wallet, amount_eth, chain_order_id, tx_hash, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [integrationId, externalOrderId, sellerWallet, amountEth, chainOrderId, txHash, status]
  );

  await publish('blockchain.escrow_created', {
    integrationId,
    externalOrderId,
    txHash,
    chainOrderId,
    status,
    createdAt: new Date().toISOString()
  });

  res.status(201).json({ integrationId, txHash, chainOrderId, status });
});

app.post('/blockchain/escrow/:id/confirm', auth(['buyer', 'admin']), async (req, res) => {
  const result = await query('SELECT * FROM blockchain_orders WHERE id = $1', [req.params.id]);
  if (result.rowCount === 0) {
    return res.status(404).json({ error: 'integration record not found' });
  }

  const order = result.rows[0];
  const contract = getContract();
  let txHash = null;

  if (contract && order.chain_order_id !== null) {
    const tx = await contract.confirmDelivery(order.chain_order_id);
    const receipt = await tx.wait();
    txHash = receipt.hash;
  }

  await query('UPDATE blockchain_orders SET status = $2, tx_hash = COALESCE($3, tx_hash), updated_at = NOW() WHERE id = $1', [
    req.params.id,
    'CONFIRMED',
    txHash
  ]);

  await publish('blockchain.escrow_confirmed', {
    integrationId: req.params.id,
    externalOrderId: order.external_order_id,
    txHash,
    confirmedAt: new Date().toISOString()
  });

  res.json({ id: req.params.id, status: 'CONFIRMED', txHash });
});

app.post('/blockchain/escrow/:id/cancel', auth(['buyer', 'admin']), async (req, res) => {
  const result = await query('SELECT * FROM blockchain_orders WHERE id = $1', [req.params.id]);
  if (result.rowCount === 0) {
    return res.status(404).json({ error: 'integration record not found' });
  }

  const order = result.rows[0];
  const contract = getContract();
  let txHash = null;

  if (contract && order.chain_order_id !== null) {
    const tx = await contract.cancelOrder(order.chain_order_id);
    const receipt = await tx.wait();
    txHash = receipt.hash;
  }

  await query('UPDATE blockchain_orders SET status = $2, tx_hash = COALESCE($3, tx_hash), updated_at = NOW() WHERE id = $1', [
    req.params.id,
    'CANCELLED',
    txHash
  ]);

  await publish('blockchain.escrow_cancelled', {
    integrationId: req.params.id,
    externalOrderId: order.external_order_id,
    txHash,
    cancelledAt: new Date().toISOString()
  });

  res.json({ id: req.params.id, status: 'CANCELLED', txHash });
});

app.use((err, req, res, _next) => {
  logger.error({ err, path: req.path }, 'blockchain-integration error');
  res.status(500).json({ error: 'internal server error' });
});

app.listen(port, () => {
  logger.info({ port }, 'blockchain-integration listening');
});
