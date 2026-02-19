CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('farmer', 'buyer', 'processor', 'admin')),
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY,
  farmer_id UUID NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  quantity_kg NUMERIC(14,3) NOT NULL,
  unit_price NUMERIC(14,2) NOT NULL,
  available_from DATE,
  available_to DATE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_farmer_id ON products(farmer_id);
CREATE INDEX IF NOT EXISTS idx_products_updated_at ON products(updated_at DESC);

CREATE TABLE IF NOT EXISTS price_changes (
  id UUID PRIMARY KEY,
  product_id UUID NOT NULL,
  old_price NUMERIC(14,2) NOT NULL,
  new_price NUMERIC(14,2) NOT NULL,
  changed_by UUID NOT NULL,
  reason TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_price_changes_product_id ON price_changes(product_id);
CREATE INDEX IF NOT EXISTS idx_price_changes_created_at ON price_changes(created_at DESC);

CREATE TABLE IF NOT EXISTS procurement_orders (
  id UUID PRIMARY KEY,
  buyer_id UUID NOT NULL,
  farmer_id UUID NOT NULL,
  product_id UUID NOT NULL,
  quantity_kg NUMERIC(14,3) NOT NULL,
  unit_price NUMERIC(14,2) NOT NULL,
  total_amount NUMERIC(16,2) NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('CREATED', 'ACCEPTED', 'IN_DELIVERY', 'DELIVERED', 'CANCELLED')),
  expected_delivery_date DATE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_buyer ON procurement_orders(buyer_id);
CREATE INDEX IF NOT EXISTS idx_orders_farmer ON procurement_orders(farmer_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON procurement_orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON procurement_orders(created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY,
  recipient_id UUID NOT NULL,
  event_type TEXT NOT NULL,
  title TEXT NOT NULL,
  payload JSONB NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created ON notifications(recipient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS blockchain_orders (
  id UUID PRIMARY KEY,
  external_order_id UUID NOT NULL,
  seller_wallet TEXT NOT NULL,
  amount_eth NUMERIC(20,8) NOT NULL,
  chain_order_id BIGINT,
  tx_hash TEXT,
  status TEXT NOT NULL CHECK (status IN ('PENDING_ONCHAIN', 'ONCHAIN_CREATED', 'CONFIRMED', 'CANCELLED')),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_blockchain_orders_external ON blockchain_orders(external_order_id);
