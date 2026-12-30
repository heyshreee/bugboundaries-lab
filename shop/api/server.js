const express = require('express');
const session = require('express-session');
const { Pool } = require('pg');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3002;
const PAYMENTS_SERVICE_URL = process.env.PAYMENTS_SERVICE_URL || 'http://payments:3012';
const IDENTITY_SERVICE = process.env.IDENTITY_SERVICE || process.env.IDENTITY_URL || 'http://identity:3001';

// Database
const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'bugboundaries',
  user: process.env.DB_USER || 'bbadmin',
  password: process.env.DB_PASSWORD,
});

// Middleware
const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        return callback(null, true);
      }
      if (allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Not allowed by CORS: ${origin}`));
    },
    credentials: true,
  })
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  name: 'shop.sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.SESSION_COOKIE_SECURE === 'true',
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000,
  },
}));

// ──────────────────────────────────────────────
// Rate limiting (fixed-window, in-memory, per IP)
// ──────────────────────────────────────────────

const rateLimitWindows = new Map();
function rateLimiter(windowMs = 60 * 1000, max = 100) {
  return (req, res, next) => {
    const key = (req.headers['x-forwarded-for'] || req.ip || 'unknown')
      .split(',')[0]
      .trim();
    const now = Date.now();
    let record = rateLimitWindows.get(key);
    if (!record || now - record.start > windowMs) {
      record = { count: 0, start: now };
      rateLimitWindows.set(key, record);
    }
    record.count++;
    res.set('RateLimit-Limit', max);
    res.set('RateLimit-Remaining', Math.max(0, max - record.count));
    res.set('RateLimit-Reset', new Date(record.start + windowMs).toISOString());
    if (record.count > max) {
      return res.status(429).json({ error: 'Too many requests, please try again later' });
    }
    next();
  };
}

app.use(rateLimiter()); // global: 100 requests/minute per IP
app.use('/auth/', rateLimiter(60 * 1000, 20)); // stricter on auth endpoints

// ──────────────────────────────────────────────
// CSRF protection (double-submit via session)
// ──────────────────────────────────────────────

function csrfProtection(req, res, next) {
  const stateChanging = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
  if (!stateChanging) {
    return next();
  }
  const token = req.headers['x-csrf-token'] || req.body._csrf;
  if (!token || !req.session.csrfToken || token !== req.session.csrfToken) {
    return res.status(403).json({ error: 'Invalid or missing CSRF token' });
  }
  next();
}

app.use(csrfProtection);

app.get('/csrf-token', (req, res) => {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(16).toString('hex');
  }
  res.json({ csrfToken: req.session.csrfToken });
});

// ──────────────────────────────────────────────
// Auth Middleware
// ──────────────────────────────────────────────

// Helper: resolve current user via identity service (shared session cookie)
async function getCurrentUser(req) {
  const sessionCookie = req.headers.cookie;
  if (!sessionCookie) return null;
  try {
    const resp = await fetch(`${IDENTITY_SERVICE}/auth/me`, {
      method: 'GET',
      headers: { Cookie: sessionCookie },
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    return data.user || null;
  } catch {
    return null;
  }
}

function requireAuth(req, res, next) {
  getCurrentUser(req).then(user => {
    if (!user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    req.session.user = user;
    next();
  });
}

function optionalAuth(req, res, next) {
  getCurrentUser(req).then(user => {
    if (user) req.session.user = user;
    next();
  });
}

// ──────────────────────────────────────────────
// Health
// ──────────────────────────────────────────────

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'shop-api', database: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', service: 'shop-api', database: 'disconnected' });
  }
});

// ──────────────────────────────────────────────
// Products
// ──────────────────────────────────────────────

app.get('/api/products', optionalAuth, async (req, res) => {
  try {
    const { category, search, sort, limit = 20, offset = 0 } = req.query;

    let query = `
      SELECT p.*, c.name as category_name, u.username as seller_name,
             (SELECT AVG(rating)::numeric(3,1) FROM reviews WHERE product_id = p.id) as avg_rating,
             (SELECT COUNT(*) FROM reviews WHERE product_id = p.id) as review_count
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      LEFT JOIN users u ON p.seller_id = u.id
      WHERE p.is_active = true
    `;
    const params = [];
    let paramCount = 0;

    if (category) {
      paramCount++;
      query += ` AND c.slug = $${paramCount}`;
      params.push(category);
    }

    if (search) {
      paramCount++;
      query += ` AND (p.name ILIKE $${paramCount} OR p.description ILIKE $${paramCount})`;
      params.push(`%${search}%`);
    }

    if (sort === 'price_asc') query += ' ORDER BY p.price ASC';
    else if (sort === 'price_desc') query += ' ORDER BY p.price DESC';
    else if (sort === 'newest') query += ' ORDER BY p.created_at DESC';
    else query += ' ORDER BY p.is_featured DESC, p.created_at DESC';

    const lim = Math.max(1, Math.min(parseInt(limit, 10) || 20, 100));
    const off = Math.max(0, parseInt(offset, 10) || 0);

    paramCount++;
    query += ` LIMIT $${paramCount}`;
    params.push(lim);

    paramCount++;
    query += ` OFFSET $${paramCount}`;
    params.push(off);

    const result = await pool.query(query, params);

    // Total count
    const countResult = await pool.query('SELECT COUNT(*) FROM products WHERE is_active = true');

    res.json({
      products: result.rows,
      total: parseInt(countResult.rows[0].count),
      limit: lim,
      offset: off,
    });
  } catch (err) {
    console.error('List products error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/products/:slug', optionalAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT p.*, c.name as category_name, u.username as seller_name,
              (SELECT AVG(rating)::numeric(3,1) FROM reviews WHERE product_id = p.id) as avg_rating,
              (SELECT COUNT(*) FROM reviews WHERE product_id = p.id) as review_count
       FROM products p
       LEFT JOIN categories c ON p.category_id = c.id
       LEFT JOIN users u ON p.seller_id = u.id
       WHERE p.slug = $1`,
      [req.params.slug]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Product not found' });
    }

    res.json({ product: result.rows[0] });
  } catch (err) {
    console.error('Get product error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/products', requireAuth, async (req, res) => {
  try {
    const {
      name, slug, description, short_description,
      price, compare_at_price, cost_price, sku,
      inventory_count, category_id, tags, images
    } = req.body;

    if (!name || !price) {
      return res.status(400).json({ error: 'Name and price are required' });
    }

    const result = await pool.query(
      `INSERT INTO products (seller_id, name, slug, description, short_description,
         price, compare_at_price, cost_price, sku, inventory_count, category_id, tags, images)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING *`,
      [
        req.session.user.id, name, slug || name.toLowerCase().replace(/\s+/g, '-'),
        description, short_description, price, compare_at_price, cost_price,
        sku, inventory_count || 0, category_id, tags, images
      ]
    );

    res.status(201).json({ product: result.rows[0] });
  } catch (err) {
    console.error('Create product error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Categories
// ──────────────────────────────────────────────

app.get('/api/categories', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT c.*, (SELECT COUNT(*) FROM products WHERE category_id = c.id AND is_active = true) as product_count
       FROM categories c ORDER BY c.name`
    );
    res.json({ categories: result.rows });
  } catch (err) {
    console.error('List categories error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Cart
// ──────────────────────────────────────────────

app.get('/api/cart', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ci.*, p.name, p.slug, p.price, p.images, p.inventory_count
       FROM cart_items ci
       JOIN products p ON ci.product_id = p.id
       WHERE ci.user_id = $1`,
      [req.session.user.id]
    );

    const total = result.rows.reduce((sum, item) => sum + (item.price * item.quantity), 0);

    res.json({ items: result.rows, total, count: result.rows.length });
  } catch (err) {
    console.error('Get cart error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/cart', requireAuth, async (req, res) => {
  try {
    const { product_id, quantity = 1 } = req.body;
    const qty = parseInt(quantity, 10);

    if (!product_id) {
      return res.status(400).json({ error: 'Product ID is required' });
    }
    if (!Number.isInteger(qty) || qty <= 0 || qty > 999) {
      return res.status(400).json({ error: 'Quantity must be a positive integer between 1 and 999' });
    }

    const existing = await pool.query(
      'SELECT * FROM cart_items WHERE user_id = $1 AND product_id = $2',
      [req.session.user.id, product_id]
    );

    if (existing.rows.length > 0) {
      await pool.query(
        'UPDATE cart_items SET quantity = quantity + $1 WHERE user_id = $2 AND product_id = $3',
        [qty, req.session.user.id, product_id]
      );
    } else {
      await pool.query(
        'INSERT INTO cart_items (user_id, product_id, quantity) VALUES ($1, $2, $3)',
        [req.session.user.id, product_id, qty]
      );
    }

    res.json({ message: 'Added to cart' });
  } catch (err) {
    console.error('Add to cart error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.put('/api/cart/:itemId', requireAuth, async (req, res) => {
  try {
    const { quantity } = req.body;

    if (quantity <= 0) {
      await pool.query('DELETE FROM cart_items WHERE id = $1 AND user_id = $2',
        [req.params.itemId, req.session.user.id]);
      return res.json({ message: 'Removed from cart' });
    }

    await pool.query(
      'UPDATE cart_items SET quantity = $1 WHERE id = $2 AND user_id = $3',
      [quantity, req.params.itemId, req.session.user.id]
    );

    res.json({ message: 'Cart updated' });
  } catch (err) {
    console.error('Update cart error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.delete('/api/cart/:itemId', requireAuth, async (req, res) => {
  try {
    await pool.query('DELETE FROM cart_items WHERE id = $1 AND user_id = $2',
      [req.params.itemId, req.session.user.id]);
    res.json({ message: 'Removed from cart' });
  } catch (err) {
    console.error('Remove from cart error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Orders
// ──────────────────────────────────────────────

app.get('/api/orders', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT o.*, (SELECT COUNT(*) FROM order_items WHERE order_id = o.id) as item_count
       FROM orders o
       WHERE o.user_id = $1
       ORDER BY o.created_at DESC`,
      [req.session.user.id]
    );

    res.json({ orders: result.rows });
  } catch (err) {
    console.error('List orders error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/orders/:id', requireAuth, async (req, res) => {
  try {
    const orderResult = await pool.query(
      'SELECT * FROM orders WHERE id = $1 AND user_id = $2',
      [req.params.id, req.session.user.id]
    );

    if (orderResult.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const itemsResult = await pool.query(
      `SELECT oi.*, p.name, p.slug, p.images
       FROM order_items oi
       JOIN products p ON oi.product_id = p.id
       WHERE oi.order_id = $1`,
      [req.params.id]
    );

    res.json({ order: { ...orderResult.rows[0], items: itemsResult.rows } });
  } catch (err) {
    console.error('Get order error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/orders', requireAuth, async (req, res) => {
  try {
    const { shipping_address, billing_address, notes, coupon_code } = req.body;

    // Get cart items
    const cartResult = await pool.query(
      `SELECT ci.*, p.price, p.name, p.inventory_count
       FROM cart_items ci
       JOIN products p ON ci.product_id = p.id
       WHERE ci.user_id = $1`,
      [req.session.user.id]
    );

    if (cartResult.rows.length === 0) {
      return res.status(400).json({ error: 'Cart is empty' });
    }

    // Calculate totals
    let subtotal = 0;
    for (const item of cartResult.rows) {
      subtotal += item.price * item.quantity;
    }

    let discount = 0;
    if (coupon_code) {
      // Atomically reserve the coupon on a single checked-out DB client so
      // BEGIN / SELECT ... FOR UPDATE / UPDATE / COMMIT share one transaction.
      const dbClient = await pool.connect();
      try {
        await dbClient.query('BEGIN');
        const couponResult = await dbClient.query(
          `SELECT * FROM coupons WHERE code = $1 AND is_active = true
           AND (expires_at IS NULL OR expires_at > NOW())
           AND (max_uses IS NULL OR used_count < max_uses)
           FOR UPDATE`,
          [coupon_code]
        );

        if (couponResult.rows.length > 0) {
          const coupon = couponResult.rows[0];
          if (!coupon.min_order_amount || subtotal >= coupon.min_order_amount) {
            if (coupon.discount_type === 'percentage') {
              discount = subtotal * (coupon.discount_value / 100);
            } else {
              discount = coupon.discount_value;
            }
            // Update used count inside the same transaction.
            await dbClient.query('UPDATE coupons SET used_count = used_count + 1 WHERE id = $1', [coupon.id]);
          }
        }

        await dbClient.query('COMMIT');
      } catch (err) {
        await dbClient.query('ROLLBACK');
        throw err;
      } finally {
        dbClient.release();
      }
    }

    const tax = subtotal * 0.08; // 8% tax
    const total = Math.max(0, subtotal + tax - discount);

    // Create order (pending until payment)
    const orderResult = await pool.query(
      `INSERT INTO orders (user_id, subtotal, tax, discount, total, shipping_address, billing_address, notes, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending')
       RETURNING *`,
      [req.session.user.id, subtotal, tax, discount, total, shipping_address, billing_address, notes]
    );

    const order = orderResult.rows[0];

    // Create order items
    for (const item of cartResult.rows) {
      await pool.query(
        `INSERT INTO order_items (order_id, product_id, quantity, unit_price, total_price)
         VALUES ($1, $2, $3, $4, $5)`,
        [order.id, item.product_id, item.quantity, item.price, item.price * item.quantity]
      );

      // Update inventory
      await pool.query(
        'UPDATE products SET inventory_count = inventory_count - $1 WHERE id = $2',
        [item.quantity, item.product_id]
      );
    }

    // Clear cart
    await pool.query('DELETE FROM cart_items WHERE user_id = $1', [req.session.user.id]);

    // Call Payments service to create a payment intent
    try {
      const paymentResponse = await fetch(`${PAYMENTS_SERVICE_URL}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: total,
          currency: 'USD',
          order_id: order.id,
          user_id: req.session.user.id,
          description: 'Order payment',
        }),
      });

      if (!paymentResponse.ok) {
        const paymentError = await paymentResponse.json().catch(() => ({}));
        await pool.query("UPDATE orders SET status = 'payment_failed' WHERE id = $1", [order.id]);
        return res.status(502).json({
          error: 'Payment processing failed',
          details: paymentError.error || 'Payment service returned an error',
        });
      }

      const paymentData = await paymentResponse.json();
      const paymentId = paymentData.payment ? paymentData.payment.id : paymentData.id;

      // Store payment record locally with the remote payment_id
      await pool.query(
        `INSERT INTO payments (order_id, user_id, amount, method, status, transaction_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [order.id, req.session.user.id, total, 'credit_card', 'completed', paymentId]
      );

      // Update order status to confirmed and store payment reference
      await pool.query(
        "UPDATE orders SET status = 'confirmed', payment_id = $1 WHERE id = $2",
        [paymentId, order.id]
      );

      order.status = 'confirmed';
      order.payment_id = paymentId;
    } catch (fetchErr) {
      console.error('Payments service unreachable:', fetchErr.message);
      await pool.query("UPDATE orders SET status = 'payment_failed' WHERE id = $1", [order.id]);
      return res.status(502).json({ error: 'Payment service is unavailable' });
    }

    res.status(201).json({ order });
  } catch (err) {
    console.error('Create order error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/orders/:id/pay', requireAuth, async (req, res) => {
  try {
    const orderResult = await pool.query(
      'SELECT * FROM orders WHERE id = $1 AND user_id = $2',
      [req.params.id, req.session.user.id]
    );

    if (orderResult.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const order = orderResult.rows[0];

    if (order.status === 'confirmed' || order.status === 'paid') {
      return res.status(400).json({ error: 'Order is already paid' });
    }

    const paymentResponse = await fetch(`${PAYMENTS_SERVICE_URL}/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: order.total,
        currency: 'USD',
        order_id: order.id,
        user_id: req.session.user.id,
        description: 'Order payment',
      }),
    });

    if (!paymentResponse.ok) {
      const paymentError = await paymentResponse.json().catch(() => ({}));
      return res.status(502).json({
        error: 'Payment processing failed',
        details: paymentError.error || 'Payment service returned an error',
      });
    }

    const paymentData = await paymentResponse.json();
    const paymentId = paymentData.payment ? paymentData.payment.id : paymentData.id;

    // Store payment locally
    await pool.query(
      `INSERT INTO payments (order_id, user_id, amount, method, status, transaction_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [order.id, req.session.user.id, order.total, 'credit_card', 'completed', paymentId]
    );

    // Update order
    await pool.query(
      "UPDATE orders SET status = 'paid', payment_id = $1 WHERE id = $2",
      [paymentId, order.id]
    );

    res.json({ order: { ...order, status: 'paid', payment_id: paymentId } });
  } catch (err) {
    console.error('Pay order error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/orders/:id/payment', requireAuth, async (req, res) => {
  try {
    const orderResult = await pool.query(
      'SELECT * FROM orders WHERE id = $1 AND user_id = $2',
      [req.params.id, req.session.user.id]
    );

    if (orderResult.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const order = orderResult.rows[0];

    if (!order.payment_id) {
      return res.status(404).json({ error: 'No payment found for this order' });
    }

    const paymentResponse = await fetch(`${PAYMENTS_SERVICE_URL}/payments/${order.payment_id}`);

    if (!paymentResponse.ok) {
      const paymentError = await paymentResponse.json().catch(() => ({}));
      return res.status(502).json({
        error: 'Failed to retrieve payment status',
        details: paymentError.error || 'Payment service returned an error',
      });
    }

    const paymentData = await paymentResponse.json();
    res.json({ payment: paymentData.payment || paymentData });
  } catch (err) {
    console.error('Get payment error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Reviews
// ──────────────────────────────────────────────

app.get('/api/products/:slug/reviews', async (req, res) => {
  try {
    const productResult = await pool.query('SELECT id FROM products WHERE slug = $1', [req.params.slug]);
    if (productResult.rows.length === 0) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const result = await pool.query(
      `SELECT r.*, u.username, u.display_name, u.avatar_url
       FROM reviews r
       JOIN users u ON r.user_id = u.id
       WHERE r.product_id = $1
       ORDER BY r.created_at DESC`,
      [productResult.rows[0].id]
    );

    res.json({ reviews: result.rows });
  } catch (err) {
    console.error('List reviews error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/products/:slug/reviews', requireAuth, async (req, res) => {
  try {
    const { rating, title, body } = req.body;

    const productResult = await pool.query('SELECT id FROM products WHERE slug = $1', [req.params.slug]);
    if (productResult.rows.length === 0) {
      return res.status(404).json({ error: 'Product not found' });
    }

    if (!rating || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'Rating must be between 1 and 5' });
    }

    // Check if already reviewed
    const existing = await pool.query(
      'SELECT id FROM reviews WHERE product_id = $1 AND user_id = $2',
      [productResult.rows[0].id, req.session.user.id]
    );

    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'You already reviewed this product' });
    }

    // Check verified purchase
    const purchase = await pool.query(
      `SELECT oi.id FROM order_items oi
       JOIN orders o ON oi.order_id = o.id
       WHERE oi.product_id = $1 AND o.user_id = $2 AND o.status = 'confirmed'`,
      [productResult.rows[0].id, req.session.user.id]
    );

    const result = await pool.query(
      `INSERT INTO reviews (product_id, user_id, rating, title, body, is_verified_purchase)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [productResult.rows[0].id, req.session.user.id, rating, title, body, purchase.rows.length > 0]
    );

    res.status(201).json({ review: result.rows[0] });
  } catch (err) {
    console.error('Create review error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Coupons
// ──────────────────────────────────────────────

app.post('/api/coupons/validate', requireAuth, async (req, res) => {
  try {
    const { code, order_total } = req.body;

    const result = await pool.query(
      `SELECT * FROM coupons WHERE code = $1 AND is_active = true
       AND (expires_at IS NULL OR expires_at > NOW())
       AND (max_uses IS NULL OR used_count < max_uses)`,
      [code]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Invalid or expired coupon' });
    }

    const coupon = result.rows[0];

    if (coupon.min_order_amount && order_total < coupon.min_order_amount) {
      return res.status(400).json({
        error: `Minimum order amount is $${coupon.min_order_amount}`,
      });
    }

    let discount;
    if (coupon.discount_type === 'percentage') {
      discount = order_total * (coupon.discount_value / 100);
    } else {
      discount = coupon.discount_value;
    }

    res.json({
      coupon: {
        code: coupon.code,
        description: coupon.description,
        discount_type: coupon.discount_type,
        discount_value: coupon.discount_value,
        discount_amount: discount,
      },
    });
  } catch (err) {
    console.error('Validate coupon error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Tickets / Support
// ──────────────────────────────────────────────

app.get('/api/tickets', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT t.*, (SELECT COUNT(*) FROM ticket_messages WHERE ticket_id = t.id) as message_count
       FROM tickets t
       WHERE t.user_id = $1
       ORDER BY t.created_at DESC`,
      [req.session.user.id]
    );

    res.json({ tickets: result.rows });
  } catch (err) {
    console.error('List tickets error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/tickets', requireAuth, async (req, res) => {
  try {
    const { subject, body, priority } = req.body;

    if (!subject || !body) {
      return res.status(400).json({ error: 'Subject and body are required' });
    }

    const result = await pool.query(
      `INSERT INTO tickets (user_id, subject, body, priority)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [req.session.user.id, subject, body, priority || 'normal']
    );

    res.status(201).json({ ticket: result.rows[0] });
  } catch (err) {
    console.error('Create ticket error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/tickets/:id', requireAuth, async (req, res) => {
  try {
    const ticketResult = await pool.query(
      'SELECT * FROM tickets WHERE id = $1',
      [req.params.id]
    );

    if (ticketResult.rows.length === 0) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    const messagesResult = await pool.query(
      `SELECT tm.*, u.username, u.display_name
       FROM ticket_messages tm
       JOIN users u ON tm.user_id = u.id
       WHERE tm.ticket_id = $1
       ORDER BY tm.created_at ASC`,
      [req.params.id]
    );

    res.json({
      ticket: ticketResult.rows[0],
      messages: messagesResult.rows,
    });
  } catch (err) {
    console.error('Get ticket error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/tickets/:id/messages', requireAuth, async (req, res) => {
  try {
    const { body } = req.body;

    if (!body) {
      return res.status(400).json({ error: 'Message body is required' });
    }

    // Verify ticket exists
    const ticketResult = await pool.query('SELECT * FROM tickets WHERE id = $1', [req.params.id]);
    if (ticketResult.rows.length === 0) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    const result = await pool.query(
      `INSERT INTO ticket_messages (ticket_id, user_id, body)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [req.params.id, req.session.user.id, body]
    );

    // Update ticket timestamp
    await pool.query('UPDATE tickets SET updated_at = NOW() WHERE id = $1', [req.params.id]);

    res.status(201).json({ message: result.rows[0] });
  } catch (err) {
    console.error('Add ticket message error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Files
// ──────────────────────────────────────────────

app.get('/api/files', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM files WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.session.user.id]
    );

    res.json({ files: result.rows });
  } catch (err) {
    console.error('List files error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ──────────────────────────────────────────────
// Static files & Frontend routes (React SPA)
// ──────────────────────────────────────────────

const frontendDir = path.join(__dirname, '..', 'frontend', 'build');

app.use(express.static(frontendDir));

app.get('/login', (req, res) => res.sendFile(path.join(frontendDir, 'index.html')));
app.get('/register', (req, res) => res.sendFile(path.join(frontendDir, 'index.html')));
app.get('/cart', (req, res) => res.sendFile(path.join(frontendDir, 'index.html')));
app.get('/orders', (req, res) => res.sendFile(path.join(frontendDir, 'index.html')));

app.get('*', (req, res) => {
  res.sendFile(path.join(frontendDir, 'index.html'));
});

// ──────────────────────────────────────────────
// Start
// ──────────────────────────────────────────────

app.listen(PORT, '0.0.0.0', () => {
  console.log(`ShopSphere API running on port ${PORT}`);
});
