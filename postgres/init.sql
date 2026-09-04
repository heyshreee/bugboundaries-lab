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
    payment_id VARCHAR(255),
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

-- ──────────────────────────────────────────────
-- OAuth Service
-- ──────────────────────────────────────────────

CREATE SCHEMA IF NOT EXISTS oauth;

CREATE TABLE oauth.oauth_clients (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    client_id VARCHAR(255) UNIQUE NOT NULL,
    client_secret VARCHAR(255) NOT NULL,
    name VARCHAR(255) NOT NULL,
    redirect_uris JSONB DEFAULT '[]',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE oauth.oauth_codes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code VARCHAR(255) UNIQUE NOT NULL,
    client_id VARCHAR(255) NOT NULL,
    user_id UUID REFERENCES users(id),
    redirect_uri TEXT NOT NULL,
    scope VARCHAR(255) DEFAULT 'openid',
    used BOOLEAN DEFAULT false,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE oauth.oauth_tokens (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    access_token VARCHAR(255) UNIQUE NOT NULL,
    refresh_token VARCHAR(255) UNIQUE NOT NULL,
    client_id VARCHAR(255) NOT NULL,
    user_id UUID REFERENCES users(id),
    scope VARCHAR(255) DEFAULT 'openid',
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    refresh_expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_oauth_codes_code ON oauth.oauth_codes(code);
CREATE INDEX idx_oauth_tokens_access ON oauth.oauth_tokens(access_token);

-- Seed OAuth client
INSERT INTO oauth.oauth_clients (client_id, client_secret, name, redirect_uris)
VALUES (
    'lab-portal-client',
    '$2b$10$placeholder_secret_will_be_replaced',
    'Lab Portal',
    '["http://portal:3016/callback", "http://localhost:3016/callback"]'
);

-- ──────────────────────────────────────────────
-- Storage Service
-- ──────────────────────────────────────────────

CREATE SCHEMA IF NOT EXISTS storage;

CREATE TABLE storage.storage_objects (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    original_name VARCHAR(500) NOT NULL,
    stored_name VARCHAR(500) NOT NULL,
    mime_type VARCHAR(100),
    size BIGINT,
    file_path VARCHAR(1000) NOT NULL,
    user_id UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_storage_user ON storage.storage_objects(user_id);

-- ──────────────────────────────────────────────
-- Payments Service
-- ──────────────────────────────────────────────

CREATE SCHEMA IF NOT EXISTS payments;

CREATE TABLE payments.payment_records (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    amount DECIMAL(10, 2) NOT NULL,
    currency VARCHAR(3) DEFAULT 'USD',
    method VARCHAR(50),
    status VARCHAR(50) DEFAULT 'pending',
    transaction_id VARCHAR(255),
    description TEXT,
    refund_id VARCHAR(255),
    refund_amount DECIMAL(10, 2),
    metadata JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE payments.webhook_subscriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    url TEXT NOT NULL,
    events TEXT[] DEFAULT ARRAY['*'],
    secret VARCHAR(255) NOT NULL,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE payments.webhook_deliveries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    webhook_id UUID REFERENCES payments.webhook_subscriptions(id),
    event VARCHAR(100),
    payload JSONB,
    delivery_id VARCHAR(255) UNIQUE,
    status VARCHAR(50) DEFAULT 'pending',
    status_code INTEGER,
    error TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_payments_status ON payments.payment_records(status);
CREATE INDEX idx_payments_txn ON payments.payment_records(transaction_id);

-- ──────────────────────────────────────────────
-- Mail Service
-- ──────────────────────────────────────────────

CREATE SCHEMA IF NOT EXISTS mail;

CREATE TABLE mail.mail_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    from_address VARCHAR(255) NOT NULL,
    to_addresses TEXT[] NOT NULL,
    subject VARCHAR(500) NOT NULL,
    body_text TEXT,
    body_html TEXT,
    is_read BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_mail_to ON mail.mail_messages(to_addresses);

-- Seed a welcome email
INSERT INTO mail.mail_messages (from_address, to_addresses, subject, body_text, body_html)
VALUES (
    'system@lab.local',
    ARRAY['admin@lab.local'],
    'BugBoundaries Lab v0.2 - System Initialized',
    'Welcome to BugBoundaries Lab v0.2. All shared infrastructure services are online.',
    '<h1>BugBoundaries Lab v0.2</h1><p>All shared infrastructure services are online.</p>'
);

-- ──────────────────────────────────────────────
-- Internal API (no new tables, uses existing)
-- ──────────────────────────────────────────────


-- ──────────
-- Connectly (Social)
-- ──────────

CREATE SCHEMA IF NOT EXISTS connectly;

CREATE TABLE connectly.posts (
    id SERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id),
    content TEXT NOT NULL,
    media_url VARCHAR(500),
    is_public BOOLEAN DEFAULT true,
    likes_count INTEGER DEFAULT 0,
    comments_count INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE connectly.comments (
    id SERIAL PRIMARY KEY,
    post_id INTEGER REFERENCES connectly.posts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id),
    content TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE connectly.follows (
    id SERIAL PRIMARY KEY,
    follower_id UUID NOT NULL REFERENCES users(id),
    following_id UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMP DEFAULT NOW(),
    UNIQUE(follower_id, following_id)
);

CREATE TABLE connectly.notifications (
    id SERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id),
    type VARCHAR(50) NOT NULL,
    reference_id INTEGER,
    content TEXT,
    is_read BOOLEAN DEFAULT false,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE connectly.messages (
    id SERIAL PRIMARY KEY,
    sender_id UUID NOT NULL REFERENCES users(id),
    receiver_id UUID NOT NULL REFERENCES users(id),
    content TEXT NOT NULL,
    is_read BOOLEAN DEFAULT false,
    created_at TIMESTAMP DEFAULT NOW()
);

-- ──────────
-- EduSpace (Education)
-- ──────────

CREATE SCHEMA IF NOT EXISTS eduspace;

CREATE TABLE eduspace.courses (
    id SERIAL PRIMARY KEY,
    instructor_id INTEGER NOT NULL,
    title VARCHAR(255) NOT NULL,
    slug VARCHAR(255) NOT NULL UNIQUE,
    description TEXT DEFAULT '',
    level VARCHAR(50) DEFAULT 'beginner',
    max_students INTEGER DEFAULT 30,
    is_published BOOLEAN DEFAULT false,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE eduspace.enrollments (
    id SERIAL PRIMARY KEY,
    course_id INTEGER REFERENCES eduspace.courses(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL,
    enrolled_at TIMESTAMP DEFAULT NOW(),
    status VARCHAR(50) DEFAULT 'active',
    UNIQUE(course_id, student_id)
);

CREATE TABLE eduspace.assignments (
    id SERIAL PRIMARY KEY,
    course_id INTEGER REFERENCES eduspace.courses(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    description TEXT DEFAULT '',
    due_date TIMESTAMP,
    max_score INTEGER DEFAULT 100,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE eduspace.submissions (
    id SERIAL PRIMARY KEY,
    assignment_id INTEGER REFERENCES eduspace.assignments(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL,
    content TEXT,
    file_url VARCHAR(500),
    submitted_at TIMESTAMP DEFAULT NOW(),
    grade INTEGER,
    feedback TEXT,
    status VARCHAR(50) DEFAULT 'submitted'
);

CREATE TABLE eduspace.grades (
    id SERIAL PRIMARY KEY,
    student_id INTEGER NOT NULL,
    course_id INTEGER REFERENCES eduspace.courses(id) ON DELETE CASCADE,
    assignment_id INTEGER REFERENCES eduspace.assignments(id) ON DELETE CASCADE,
    score INTEGER,
    graded_at TIMESTAMP DEFAULT NOW(),
    UNIQUE(student_id, assignment_id)
);

-- ──────────
-- HelpDesk Service
-- ──────────

CREATE SCHEMA IF NOT EXISTS helpdesk;

CREATE TABLE helpdesk.tickets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    customer_id UUID REFERENCES users(id),
    agent_id UUID REFERENCES users(id),
    subject VARCHAR(500) NOT NULL,
    body TEXT NOT NULL,
    status VARCHAR(50) DEFAULT 'open',
    priority VARCHAR(20) DEFAULT 'normal',
    category VARCHAR(100),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_helpdesk_tickets_customer ON helpdesk.tickets(customer_id);
CREATE INDEX idx_helpdesk_tickets_status ON helpdesk.tickets(status);
CREATE INDEX idx_helpdesk_tickets_agent ON helpdesk.tickets(agent_id);

CREATE TABLE helpdesk.messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    ticket_id UUID REFERENCES helpdesk.tickets(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id),
    body TEXT NOT NULL,
    message_type VARCHAR(50) DEFAULT 'customer_comment',
    is_internal BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_helpdesk_messages_ticket ON helpdesk.messages(ticket_id);

CREATE TABLE helpdesk.attachments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    ticket_id UUID REFERENCES helpdesk.tickets(id) ON DELETE CASCADE,
    message_id UUID REFERENCES helpdesk.messages(id),
    file_id UUID,
    filename VARCHAR(500),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE helpdesk.kb_articles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    title VARCHAR(500) NOT NULL,
    slug VARCHAR(200) UNIQUE NOT NULL,
    content TEXT NOT NULL,
    category VARCHAR(100),
    author_id UUID REFERENCES users(id),
    views INTEGER DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE helpdesk.agent_stats (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    agent_id UUID REFERENCES users(id),
    tickets_resolved INTEGER DEFAULT 0,
    avg_response_time INTEGER,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Seed knowledge base articles
INSERT INTO helpdesk.kb_articles (title, slug, content, category, author_id) VALUES
(
    'How to request a refund',
    'how-to-request-refund',
    'To request a refund for a recent purchase, open a ticket with your order number and reason. Refunds are typically processed within 5-7 business days after approval.',
    'billing',
    (SELECT id FROM users WHERE username = 'admin')
),
(
    'Resetting your account password',
    'reset-account-password',
    'You can reset your password from the login screen using the forgot-password link. A reset link will be emailed to your registered address and expires in 24 hours.',
    'account',
    (SELECT id FROM users WHERE username = 'admin')
),
(
    'Shipping times and tracking',
    'shipping-times-tracking',
    'Standard shipping takes 3-5 business days and expedited shipping 1-2 business days. Tracking numbers are emailed once your order ships.',
    'product',
    (SELECT id FROM users WHERE username = 'admin')
);

-- Seed agent stats for the admin support agent
INSERT INTO helpdesk.agent_stats (agent_id, tickets_resolved, avg_response_time)
SELECT id, 42, 15 FROM users WHERE username = 'admin';

-- ══════════════════════════════════════════════
-- Cross-App Seed Data
-- ══════════════════════════════════════════════

-- ── Connectly: Posts ──────────────────────────

INSERT INTO connectly.posts (user_id, content, is_public, likes_count, comments_count) VALUES
((SELECT id FROM users WHERE username = 'admin'), 'Welcome to Connectly! This is the first post on our new social platform.', true, 5, 2),
((SELECT id FROM users WHERE username = 'testuser'), 'Just finished the Web Security course on EduSpace. Highly recommend the SQL injection module!', true, 3, 1),
((SELECT id FROM users WHERE username = 'seller'), 'ShopSphere tip: always check for coupon codes before checkout. Youd be surprised how many are available.', true, 8, 3),
((SELECT id FROM users WHERE username = 'admin'), 'Lab update: weve added 3 new applications this week. Connectly, EduSpace, and HelpDesk are now live.', true, 12, 4),
((SELECT id FROM users WHERE username = 'testuser'), 'Anyone else having issues with the OAuth flow? Getting a 400 on the callback URL.', true, 1, 2),
((SELECT id FROM users WHERE username = 'seller'), 'Pro tip for bug bounty hunters: always check the robots.txt first. Found 3 hidden admin endpoints today.', true, 15, 1);

-- ── Connectly: Comments ───────────────────────

INSERT INTO connectly.comments (post_id, user_id, content) VALUES
(1, (SELECT id FROM users WHERE username = 'testuser'), 'Great to be here! Looking forward to the community.'),
(1, (SELECT id FROM users WHERE username = 'seller'), 'Welcome everyone! This platform looks amazing.'),
(2, (SELECT id FROM users WHERE username = 'admin'), 'Glad you liked it! We are adding more courses next week.'),
(3, (SELECT id FROM users WHERE username = 'testuser'), 'Thanks for the tip! Saved $15 on my last order.'),
(3, (SELECT id FROM users WHERE username = 'admin'), 'Good advice. We should document all available coupons.'),
(5, (SELECT id FROM users WHERE username = 'admin'), 'Can you share the exact error message? Might be a redirect_uri mismatch.'),
(5, (SELECT id FROM users WHERE username = 'seller'), 'I had the same issue. Make sure the callback URL matches exactly.');

-- ── Connectly: Follows ────────────────────────

INSERT INTO connectly.follows (follower_id, following_id) VALUES
((SELECT id FROM users WHERE username = 'testuser'), (SELECT id FROM users WHERE username = 'admin')),
((SELECT id FROM users WHERE username = 'testuser'), (SELECT id FROM users WHERE username = 'seller')),
((SELECT id FROM users WHERE username = 'admin'), (SELECT id FROM users WHERE username = 'testuser')),
((SELECT id FROM users WHERE username = 'seller'), (SELECT id FROM users WHERE username = 'admin')),
((SELECT id FROM users WHERE username = 'seller'), (SELECT id FROM users WHERE username = 'testuser'));

-- ── Connectly: Messages ───────────────────────

INSERT INTO connectly.messages (sender_id, receiver_id, content, is_read) VALUES
((SELECT id FROM users WHERE username = 'testuser'), (SELECT id FROM users WHERE username = 'admin'), 'Hey, I found a potential IDOR in the shop API. The /api/orders endpoint exposes other users orders.', false),
((SELECT id FROM users WHERE username = 'admin'), (SELECT id FROM users WHERE username = 'testuser'), 'Thanks for reporting! Can you provide the exact request and response?', false),
((SELECT id FROM users WHERE username = 'seller'), (SELECT id FROM users WHERE username = 'testuser'), 'Nice catch on the IDOR. Let me know if you need help writing the report.', false);

-- ── EduSpace: Courses ─────────────────────────

INSERT INTO eduspace.courses (instructor_id, title, slug, description, level, max_students, is_published) VALUES
(1, 'Web Application Security', 'web-app-security', 'Comprehensive course covering OWASP Top 10, penetration testing methodology, and real-world bug bounty techniques.', 'intermediate', 50, true),
(1, 'Introduction to Bug Bounty', 'intro-bug-bounty', 'Learn the fundamentals of bug bounty hunting, from recon to report writing.', 'beginner', 100, true),
(1, 'Advanced API Security', 'advanced-api-security', 'Deep dive into API security testing including GraphQL, REST, and gRPC vulnerabilities.', 'advanced', 30, true);

-- ── EduSpace: Enrollments ─────────────────────

INSERT INTO eduspace.enrollments (course_id, student_id, status) VALUES
(1, 1, 'active'),
(1, 2, 'active'),
(2, 1, 'active'),
(2, 2, 'active'),
(3, 1, 'active');

-- ── EduSpace: Assignments ─────────────────────

INSERT INTO eduspace.assignments (course_id, title, description, due_date, max_score) VALUES
(1, 'OWASP Top 10 Recon', 'Identify and document 3 vulnerabilities from the OWASP Top 10 in the lab environment.', '2026-12-31', 100),
(1, 'SQL Injection Lab', 'Find and exploit a SQL injection vulnerability in ShopSphere. Document the full attack chain.', '2026-12-31', 100),
(2, 'First Recon Report', 'Perform reconnaissance on the lab and submit a report of all discovered assets.', '2026-12-31', 50),
(3, 'GraphQL Introspection', 'Use GraphQL introspection to discover all available queries and mutations.', '2026-12-31', 100);

-- ── EduSpace: Submissions ─────────────────────

INSERT INTO eduspace.submissions (assignment_id, student_id, content, grade, feedback) VALUES
(1, 1, 'Found reflected XSS in shop search, IDOR in order API, and weak session management in identity service.', 85, 'Good work on the XSS and IDOR. Session management finding needs more evidence.'),
(3, 1, 'Discovered 15 subdomains, 3 API endpoints, and 2 hidden admin panels.', 92, 'Excellent recon coverage. Nice use of certificate transparency.'),
(3, 2, 'Found 8 subdomains and 1 API endpoint.', 60, 'Needs more thorough enumeration. Try using multiple recon tools.');

-- ── EduSpace: Grades ──────────────────────────

INSERT INTO eduspace.grades (student_id, course_id, assignment_id, score) VALUES
(1, 1, 1, 85),
(1, 2, 3, 92),
(2, 2, 3, 60);

-- ── HelpDesk: Tickets ─────────────────────────

INSERT INTO helpdesk.tickets (customer_id, agent_id, subject, body, status, priority, category) VALUES
((SELECT id FROM users WHERE username = 'testuser'), (SELECT id FROM users WHERE username = 'admin'), 'Cannot access my order history', 'When I try to view my order history at /api/orders, I get a 403 Forbidden error. I am logged in as user@lab.local. This started happening after the latest update.', 'open', 'high', 'technical'),
((SELECT id FROM users WHERE username = 'seller'), NULL, 'Product listing not showing images', 'My product images are not displaying on the shop page. The images are uploaded to the storage service but they dont render in the browser. Console shows CORS errors.', 'open', 'normal', 'technical'),
((SELECT id FROM users WHERE username = 'testuser'), (SELECT id FROM users WHERE username = 'admin'), 'Refund request for order #3', 'I would like to request a refund for my recent order. The product arrived damaged. Order number is visible in my order history.', 'resolved', 'low', 'billing');

-- ── HelpDesk: Ticket Messages ─────────────────

INSERT INTO helpdesk.messages (ticket_id, user_id, body, message_type, is_internal) VALUES
((SELECT id FROM helpdesk.tickets WHERE subject = 'Cannot access my order history' LIMIT 1), (SELECT id FROM users WHERE username = 'admin'), 'Thank you for reporting this. Can you share the exact error message you are seeing? Also, are you using the API directly or the web interface?', 'agent_reply', false),
((SELECT id FROM helpdesk.tickets WHERE subject = 'Cannot access my order history' LIMIT 1), (SELECT id FROM users WHERE username = 'admin'), 'Note: This might be related to the recent permission changes. Need to check the RBAC config.', 'agent_reply', true),
((SELECT id FROM helpdesk.tickets WHERE subject = 'Refund request for order #3' LIMIT 1), (SELECT id FROM users WHERE username = 'admin'), 'Your refund has been processed. You should see the credit within 5-7 business days.', 'agent_reply', false),
((SELECT id FROM helpdesk.tickets WHERE subject = 'Refund request for order #3' LIMIT 1), (SELECT id FROM users WHERE username = 'testuser'), 'Thank you for the quick resolution!', 'customer_comment', false);