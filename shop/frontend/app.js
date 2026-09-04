// BugBoundaries Lab — ShopSphere v0.1 Frontend

const API = '/api';

// ──────────────────────────────────────────────
// Auth
// ──────────────────────────────────────────────

let currentUser = null;

async function checkAuth() {
  try {
    const res = await fetch(`${API.replace('/api', '')}/auth/me`, { credentials: 'include' });
    if (res.ok) {
      const data = await res.json();
      currentUser = data.user;
      updateAuthUI();
      loadCart();
    }
  } catch (e) {
    // Not logged in
  }
}

function updateAuthUI() {
  const authButtons = document.getElementById('auth-buttons');
  const userMenu = document.getElementById('user-menu');
  const userDisplay = document.getElementById('user-display');

  if (currentUser) {
    if (authButtons) authButtons.style.display = 'none';
    if (userMenu) userMenu.style.display = 'flex';
    if (userDisplay) userDisplay.textContent = `Hi, ${currentUser.display_name || currentUser.username}`;
  } else {
    if (authButtons) authButtons.style.display = 'flex';
    if (userMenu) userMenu.style.display = 'none';
  }
}

async function logout() {
  await fetch(`${API.replace('/api', '')}/auth/logout`, {
    method: 'POST',
    credentials: 'include',
  });
  currentUser = null;
  updateAuthUI();
  window.location.href = '/';
}

// ──────────────────────────────────────────────
// Products
// ──────────────────────────────────────────────

async function loadProducts(params = {}) {
  const grid = document.getElementById('product-grid');
  if (!grid) return;

  try {
    const query = new URLSearchParams(params).toString();
    const res = await fetch(`${API}/products?${query}`);
    const data = await res.json();

    if (data.products.length === 0) {
      grid.innerHTML = '<div class="loading">No products found.</div>';
      return;
    }

    grid.innerHTML = data.products.map(p => `
      <div class="product-card">
        <h3>${escapeHtml(p.name)}</h3>
        <p class="description">${escapeHtml(p.short_description || p.description || '')}</p>
        <div class="price">
          $${parseFloat(p.price).toFixed(2)}
          ${p.compare_at_price ? `<span class="compare">$${parseFloat(p.compare_at_price).toFixed(2)}</span>` : ''}
        </div>
        <div class="meta">
          <span class="rating">${'★'.repeat(Math.round(p.avg_rating || 0))}${'☆'.repeat(5 - Math.round(p.avg_rating || 0))} (${p.review_count || 0})</span>
          <span>${p.category_name || ''}</span>
        </div>
        ${p.tags ? `<div class="tags">${p.tags.map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
        <button class="btn btn-primary btn-sm" onclick="addToCart('${p.id}')">Add to Cart</button>
      </div>
    `).join('');
  } catch (err) {
    grid.innerHTML = '<div class="loading">Failed to load products.</div>';
  }
}

// ──────────────────────────────────────────────
// Cart
// ──────────────────────────────────────────────

async function loadCart() {
  if (!currentUser) return;

  try {
    const res = await fetch(`${API}/cart`, { credentials: 'include' });
    const data = await res.json();
    const countEl = document.getElementById('cart-count');
    if (countEl) countEl.textContent = data.count;
  } catch (e) {
    // ignore
  }
}

async function addToCart(productId) {
  if (!currentUser) {
    window.location.href = '/login';
    return;
  }

  try {
    const res = await fetch(`${API}/cart`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ product_id: productId }),
    });

    if (res.ok) {
      loadCart();
      alert('Added to cart!');
    }
  } catch (e) {
    alert('Failed to add to cart');
  }
}

// ──────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ──────────────────────────────────────────────
// Search & Filter
// ──────────────────────────────────────────────

function initFilters() {
  const search = document.getElementById('search');
  const sort = document.getElementById('sort');

  if (search) {
    let timeout;
    search.addEventListener('input', () => {
      clearTimeout(timeout);
      timeout = setTimeout(() => {
        const params = {};
        if (search.value) params.search = search.value;
        if (sort && sort.value) params.sort = sort.value;
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('category')) params.category = urlParams.get('category');
        loadProducts(params);
      }, 300);
    });
  }

  if (sort) {
    sort.addEventListener('change', () => {
      const params = {};
      if (search && search.value) params.search = search.value;
      if (sort.value) params.sort = sort.value;
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('category')) params.category = urlParams.get('category');
      loadProducts(params);
    });
  }
}

// ──────────────────────────────────────────────
// Init
// ──────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  checkAuth();
  initFilters();

  // Load products with category from URL
  const urlParams = new URLSearchParams(window.location.search);
  const category = urlParams.get('category');
  const params = {};
  if (category) params.category = category;
  loadProducts(params);
});
