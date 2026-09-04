-- BugBoundaries Lab — Database Schema
-- v0.1: Foundation tables

-- Extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ──────────────────────────────────────────────
-- Users & Authentication
-- ──────────────────────────────────────────────

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) UNIQUE NOT NULL,
    username VARCHAR(100) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    display_name VARCHAR(255),
    role VARCHAR(50) DEFAULT 'user',
    is_active BOOLEAN DEFAULT true,
    is_verified BOOLEAN DEFAULT false,
    avatar_url VARCHAR(500),
    bio TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE sessions (
    sid VARCHAR NOT NULL COLLATE "default",
    sess JSON NOT NULL,
    expire TIMESTAMP NOT NULL,
    PRIMARY KEY (sid)
);

CREATE INDEX idx_sessions_expire ON sessions(expire);

-- ──────────────────────────────────────────────
-- Organizations
-- ──────────────────────────────────────────────

CREATE TABLE organizations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(100) UNIQUE NOT NULL,
    description TEXT,
    logo_url VARCHAR(500),
    owner_id UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE organization_members (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    role VARCHAR(50) DEFAULT 'member',
    joined_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(organization_id, user_id)
);

-- ──────────────────────────────────────────────
-- Products & Catalog
-- ──────────────────────────────────────────────

CREATE TABLE categories (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(100) UNIQUE NOT NULL,
    description TEXT,
    parent_id UUID REFERENCES categories(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE products (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id UUID REFERENCES organizations(id),
    seller_id UUID REFERENCES users(id),
    name VARCHAR(500) NOT NULL,
    slug VARCHAR(200) NOT NULL,
    description TEXT,
    short_description VARCHAR(500),
    price DECIMAL(10, 2) NOT NULL,
    compare_at_price DECIMAL(10, 2),
    cost_price DECIMAL(10, 2),
    sku VARCHAR(100),
    inventory_count INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT true,
    is_featured BOOLEAN DEFAULT false,
    category_id UUID REFERENCES categories(id),
    tags TEXT[],
    images TEXT[],
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_products_seller ON products(seller_id);
CREATE INDEX idx_products_category ON products(category_id);
CREATE INDEX idx_products_active ON products(is_active);

-- ──────────────────────────────────────────────
-- Orders & Payments
-- ──────────────────────────────────────────────

CREATE TABLE orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id),
    status VARCHAR(50) DEFAULT 'pending',
    subtotal DECIMAL(10, 2) NOT NULL,
    tax DECIMAL(10, 2) DEFAULT 0,
    discount DECIMAL(10, 2) DEFAULT 0,
    total DECIMAL(10, 2) NOT NULL,
    shipping_address JSONB,
    billing_address JSONB,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE order_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID REFERENCES orders(id) ON DELETE CASCADE,
    product_id UUID REFERENCES products(id),
    quantity INTEGER NOT NULL,
    unit_price DECIMAL(10, 2) NOT NULL,
    total_price DECIMAL(10, 2) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID REFERENCES orders(id),
    user_id UUID REFERENCES users(id),
    amount DECIMAL(10, 2) NOT NULL,
    currency VARCHAR(3) DEFAULT 'USD',
    method VARCHAR(50),
    status VARCHAR(50) DEFAULT 'pending',
    transaction_id VARCHAR(255),
    metadata JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_orders_user ON orders(user_id);
CREATE INDEX idx_payments_order ON payments(order_id);

-- ──────────────────────────────────────────────
-- Cart
-- ──────────────────────────────────────────────

CREATE TABLE cart_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    product_id UUID REFERENCES products(id) ON DELETE CASCADE,
    quantity INTEGER DEFAULT 1,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(user_id, product_id)
);

-- ──────────────────────────────────────────────
-- Reviews
-- ──────────────────────────────────────────────

CREATE TABLE reviews (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id UUID REFERENCES products(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id),
    rating INTEGER CHECK (rating >= 1 AND rating <= 5),
    title VARCHAR(255),
    body TEXT,
    is_verified_purchase BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_reviews_product ON reviews(product_id);

-- ──────────────────────────────────────────────
-- Coupons
-- ──────────────────────────────────────────────

CREATE TABLE coupons (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code VARCHAR(50) UNIQUE NOT NULL,
    description TEXT,
    discount_type VARCHAR(20) DEFAULT 'percentage',
    discount_value DECIMAL(10, 2) NOT NULL,
    min_order_amount DECIMAL(10, 2),
    max_uses INTEGER,
    used_count INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT true,
    expires_at TIMESTAMP WITH TIME ZONE,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ──────────────────────────────────────────────
-- Support / Tickets
-- ──────────────────────────────────────────────

CREATE TABLE tickets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id),
    subject VARCHAR(500) NOT NULL,
    body TEXT NOT NULL,
    status VARCHAR(50) DEFAULT 'open',
    priority VARCHAR(20) DEFAULT 'normal',
    assigned_to UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE ticket_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    ticket_id UUID REFERENCES tickets(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id),
    body TEXT NOT NULL,
    is_internal BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_tickets_user ON tickets(user_id);
CREATE INDEX idx_tickets_status ON tickets(status);

-- ──────────────────────────────────────────────
-- Files / Uploads
-- ──────────────────────────────────────────────

CREATE TABLE files (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id),
    original_name VARCHAR(500),
    stored_name VARCHAR(500),
    mime_type VARCHAR(100),
    size BIGINT,
    path VARCHAR(1000),
    is_public BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ──────────────────────────────────────────────
-- Lab Engine — Events & Challenges
-- ──────────────────────────────────────────────

CREATE TABLE lab_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    event_type VARCHAR(100) NOT NULL,
    source_service VARCHAR(100),
    user_id UUID,
    payload JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_lab_events_type ON lab_events(event_type);
CREATE INDEX idx_lab_events_user ON lab_events(user_id);
CREATE INDEX idx_lab_events_created ON lab_events(created_at);

CREATE TABLE lab_challenges (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    slug VARCHAR(100) UNIQUE NOT NULL,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    category VARCHAR(100),
    difficulty INTEGER DEFAULT 1,
    is_active BOOLEAN DEFAULT true,
    hints TEXT[],
    solution TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE lab_progress (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id),
    challenge_id UUID REFERENCES lab_challenges(id),
    status VARCHAR(50) DEFAULT 'not_started',
    attempts INTEGER DEFAULT 0,
    solved_at TIMESTAMP WITH TIME ZONE,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(user_id, challenge_id)
);

-- ──────────────────────────────────────────────
-- Seed Data
-- ──────────────────────────────────────────────

-- Admin user (password: admin123)
INSERT INTO users (email, username, password_hash, display_name, role, is_verified)
VALUES (
    'admin@lab.local',
    'admin',
    '$2b$10$SuikEKKvF7gDYfTs47ekh.Kt2DU2/C9PesMo/SUWglG/AcKzJnpNO',
    'Lab Admin',
    'admin',
    true
);

-- Test user (password: user123)
INSERT INTO users (email, username, password_hash, display_name, role, is_verified)
VALUES (
    'user@lab.local',
    'testuser',
    '$2b$10$1LmkO1hXb1P3uwAPB19sz.ipwwB7br.9bkoaZ7wdZ23TySwRqCat.',
    'Test User',
    'user',
    true
);

-- Seller user (password: seller123)
INSERT INTO users (email, username, password_hash, display_name, role, is_verified)
VALUES (
    'seller@lab.local',
    'seller',
    '$2b$10$wGKKqzjOFwsHnzDQx1lfgefrfMzDjquRhcSmeVksSg7hezFQVUASy',
    'Shop Seller',
    'seller',
    true
);

-- Organization
INSERT INTO organizations (name, slug, description, owner_id)
SELECT 'TechHaven Store', 'techhaven', 'A technology products store', id
FROM users WHERE username = 'seller';

-- Categories
INSERT INTO categories (name, slug, description) VALUES
('Electronics', 'electronics', 'Phones, laptops, gadgets'),
('Software', 'software', 'Applications and licenses'),
('Services', 'services', 'Digital services and subscriptions');

-- Products
DO $$
DECLARE
    seller_id UUID;
    org_id UUID;
    elec_id UUID;
    sw_id UUID;
    svc_id UUID;
BEGIN
    SELECT id INTO seller_id FROM users WHERE username = 'seller';
    SELECT id INTO org_id FROM organizations WHERE slug = 'techhaven';
    SELECT id INTO elec_id FROM categories WHERE slug = 'electronics';
    SELECT id INTO sw_id FROM categories WHERE slug = 'software';
    SELECT id INTO svc_id FROM categories WHERE slug = 'services';

    INSERT INTO products (seller_id, organization_id, name, slug, description, short_description, price, inventory_count, category_id, tags, is_featured) VALUES
    (seller_id, org_id, 'Wireless Mouse Pro', 'wireless-mouse-pro', 'High-precision wireless mouse with ergonomic design', 'Ergonomic wireless mouse', 29.99, 150, elec_id, ARRAY['mouse','wireless','ergonomic'], true),
    (seller_id, org_id, 'USB-C Hub 7-in-1', 'usb-c-hub-7in-1', 'Multi-port USB-C hub with HDMI, USB-A, SD card reader', '7-in-1 USB-C hub', 49.99, 80, elec_id, ARRAY['usb-c','hub','adapter'], false),
    (seller_id, org_id, 'Mechanical Keyboard TKL', 'mechanical-keyboard-tkl', 'Tenkeyless mechanical keyboard with Cherry MX switches', 'TKL mechanical keyboard', 89.99, 45, elec_id, ARRAY['keyboard','mechanical','tkl'], true),
    (seller_id, org_id, '4K Webcam', '4k-webcam', '4K Ultra HD webcam with auto-focus and noise cancellation', '4K webcam with mic', 79.99, 60, elec_id, ARRAY['webcam','4k','streaming'], false),
    (seller_id, org_id, 'VPN License 1-Year', 'vpn-license-1yr', '1-year premium VPN license with unlimited bandwidth', '1-year VPN subscription', 59.99, 999, sw_id, ARRAY['vpn','privacy','security'], false),
    (seller_id, org_id, 'Cloud Storage 100GB', 'cloud-storage-100gb', '100GB cloud storage with end-to-end encryption', '100GB encrypted storage', 9.99, 999, svc_id, ARRAY['cloud','storage','encrypted'], false),
    (seller_id, org_id, 'Password Manager Pro', 'password-manager-pro', 'Premium password manager with 2FA support', 'Password manager subscription', 29.99, 999, sw_id, ARRAY['password','security','2fa'], true),
    (seller_id, org_id, 'Web Hosting Basic', 'web-hosting-basic', 'Basic web hosting plan with 10GB SSD', '10GB web hosting', 5.99, 999, svc_id, ARRAY['hosting','web','ssd'], false);
END $$;

-- Coupons
INSERT INTO coupons (code, description, discount_type, discount_value, min_order_amount, max_uses, created_by, expires_at)
SELECT
    'WELCOME10',
    '10% off your first order',
    'percentage',
    10.00,
    25.00,
    100,
    id,
    NOW() + INTERVAL '90 days'
FROM users WHERE username = 'admin';

INSERT INTO coupons (code, description, discount_type, discount_value, min_order_amount, max_uses, created_by, expires_at)
SELECT
    'SAVE20',
    '$20 off orders over $100',
    'fixed',
    20.00,
    100.00,
    50,
    id,
    NOW() + INTERVAL '30 days'
FROM users WHERE username = 'admin';

-- Sample tickets
INSERT INTO tickets (user_id, subject, body, status, priority)
SELECT id, 'Order not received', 'I placed order #1 but never received it. Can you help?', 'open', 'high'
FROM users WHERE username = 'testuser';

INSERT INTO tickets (user_id, subject, body, status, priority)
SELECT id, 'Refund request', 'I would like a refund for my recent purchase.', 'in_progress', 'normal'
FROM users WHERE username = 'testuser';
