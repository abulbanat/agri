const amqp = require('amqplib');
const { rabbitmqUrl } = require('./config');
const { logger } = require('./logger');

let channel;
let connection;

async function getChannel() {
  if (channel) {
    return channel;
  }
  if (!rabbitmqUrl) {
    throw new Error('RABBITMQ_URL is required for this service');
  }

  connection = await amqp.connect(rabbitmqUrl);
  channel = await connection.createChannel();
  await channel.assertExchange('agri.events', 'topic', { durable: true });

  connection.on('error', (err) => {
    logger.error({ err }, 'RabbitMQ connection error');
  });

  return channel;
}

async function publish(routingKey, payload) {
  const ch = await getChannel();
  ch.publish('agri.events', routingKey, Buffer.from(JSON.stringify(payload)), {
    contentType: 'application/json',
    persistent: true
  });
}

async function subscribe(queueName, bindingKeys, onMessage) {
  const ch = await getChannel();
  await ch.assertQueue(queueName, { durable: true });

  for (const key of bindingKeys) {
    await ch.bindQueue(queueName, 'agri.events', key);
  }

  ch.consume(queueName, async (message) => {
    if (!message) {
      return;
    }
    try {
      const payload = JSON.parse(message.content.toString());
      await onMessage(payload, message.fields.routingKey);
      ch.ack(message);
    } catch (err) {
      logger.error({ err }, 'Failed to process event message');
      ch.nack(message, false, false);
    }
  });
}

module.exports = {
  getChannel,
  publish,
  subscribe
};
