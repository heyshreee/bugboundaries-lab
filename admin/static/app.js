/* ================================================================
   BugBoundaries Lab — Instructor Console App
   ================================================================ */

(function () {
  'use strict';

  const API_BASE = '';

  let currentView = 'dashboard';
  let learnersPage = 0;
  let eventsPage = 0;
  let autoRefreshTimer = null;
  const PAGE_SIZE = 20;

  function $(sel) { return document.querySelector(sel); }
  function $$(sel) { return document.querySelectorAll(sel); }

  // ── API (same-origin, credentials included for Identity-backed auth) ──
  async function apiRequest(path, options = {}) {
    const headers = {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      ...options.headers,
    };
    const res = await fetch(`${API_BASE}${path}`, {
      credentials: 'include',
      headers,
      ...options,
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error(res.status === 401 ? 'Authentication required' : 'Administrator authorization required');
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    if (res.status === 204) return null;
    return await res.json();
  }

  // ── Navigation ───────────────────────────────────────────────
  function switchView(view) {
    currentView = view;
    $$('.nav-item').forEach((el) => el.classList.remove('active'));
    $(`.nav-item[data-view="${view}"]`).classList.add('active');
    $$('.view').forEach((el) => el.classList.remove('active'));
    $(`#view-${view}`).classList.add('active');
    loadView(view);
  }

  function loadView(view) {
    switch (view) {
      case 'dashboard': loadDashboard(); break;
      case 'learners': loadLearners(); break;
      case 'events': loadEvents(); break;
      case 'challenges': loadChallenges(); break;
      case 'services': loadServices(); break;
      case 'config': loadConfig(); break;
      case 'diagnostics': loadDiagnostics(); break;
    }
  }

  // ── Helpers ──────────────────────────────────────────────────
  function esc(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = String(str);
    return div.innerHTML;
  }

  function formatDate(iso) {
    if (!iso) return '—';
    try { return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }); } catch { return iso; }
  }
  function formatDateTime(iso) {
    if (!iso) return '—';
    try { return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }); } catch { return iso; }
  }

  function renderPagination(sel, currentPage, total, pageSize, onPage) {
    const totalPages = Math.ceil(total / pageSize);
    const container = $(sel);
    if (totalPages <= 1) { container.innerHTML = ''; return; }
    let html = '';
    html += `<button ${currentPage === 0 ? 'disabled' : ''} data-page="${currentPage - 1}">Prev</button>`;
    html += `<span class="page-info">Page ${currentPage + 1} of ${totalPages}</span>`;
    html += `<button ${currentPage >= totalPages - 1 ? 'disabled' : ''} data-page="${currentPage + 1}">Next</button>`;
    container.innerHTML = html;
    container.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', function () {
        if (!this.disabled) onPage(parseInt(this.dataset.page, 10));
      });
    });
  }

  // ── Dashboard ────────────────────────────────────────────────
  async function loadDashboard() {
    try {
      const [services, learners, events, challenges] = await Promise.all([
        apiRequest('/api/admin/services'),
        apiRequest('/api/admin/learners?limit=1'),
        apiRequest('/api/admin/events?limit=1'),
        apiRequest('/api/admin/challenges'),
      ]);

      $('#stat-learners').textContent = learners ? learners.total : '—';
      $('#stat-events').textContent = events ? events.count : '—';
      $('#stat-events-today').textContent = '—';
      $('#stat-events-today-date').textContent = '';
      const rate = services && services.summary
        ? Math.round((services.summary.up / services.summary.total) * 100) : 0;
      $('#stat-completion-rate').textContent = rate + '%';
      $('#stat-completion-detail').textContent = `${services.summary.up} of ${services.summary.total} services up`;

      renderBarChart('#events-by-type-chart', [], 1);
      renderBarChart('#challenge-completions-chart', (challenges.challenges || []).map((c) => ({
        label: c.name, value: 0, color: 'muted',
      })), 1);
    } catch (err) {
      console.error('Dashboard error:', err);
      $('#stat-learners').textContent = '—';
      $('#stat-events').textContent = '—';
    }
  }

  function renderBarChart(containerSel, items, maxVal) {
    const container = $(containerSel);
    if (!items.length) { container.innerHTML = '<div class="empty-cell">No data yet</div>'; return; }
    const sorted = [...items].sort((a, b) => b.value - a.value).slice(0, 10);
    container.innerHTML = sorted.map((item) => {
      const pct = maxVal > 0 ? Math.max((item.value / maxVal) * 100, 1) : 1;
      return `
        <div class="chart-bar-row">
          <div class="chart-bar-label" title="${esc(item.label)}">${esc(item.label)}</div>
          <div class="chart-bar-track"><div class="chart-bar-fill muted" style="width:${pct}%"></div></div>
          <div class="chart-bar-count">${item.value}</div>
        </div>`;
    }).join('');
  }

  // ── Learners ─────────────────────────────────────────────────
  async function loadLearners() {
    const search = ($('#learner-search') || {}).value || '';
    const offset = learnersPage * PAGE_SIZE;
    try {
      const data = await apiRequest(`/api/admin/learners?limit=${PAGE_SIZE}&offset=${offset}`);
      let learners = data.learners || [];
      if (search) {
        const q = search.toLowerCase();
        learners = learners.filter((l) => l.name.toLowerCase().includes(q) || l.email.toLowerCase().includes(q));
      }
      $('#learners-body').innerHTML = learners.map((l) => `
        <tr>
          <td><strong>${esc(l.name)}</strong></td>
          <td>${esc(l.email)}</td>
          <td>${l.started || 0}</td>
          <td>${l.completed || 0}</td>
          <td>${formatDate(l.created_at)}</td>
        </tr>
      `).join('');
      renderPagination('#learners-pagination', learnersPage, data.total || 0, PAGE_SIZE, (p) => {
        learnersPage = p;
        loadLearners();
      });
    } catch (err) {
      $('#learners-body').innerHTML = '<tr><td colspan="5" class="empty-cell">Failed to load learners</td></tr>';
      console.error('Learners error:', err);
    }
  }

  // ── Events ───────────────────────────────────────────────────
  async function loadEvents() {
    const typeFilter = ($('#event-type-filter') || {}).value || '';
    const offset = eventsPage * PAGE_SIZE;
    let url = `/api/admin/events?limit=${PAGE_SIZE}&offset=${offset}`;
    if (typeFilter) url += `&type=${encodeURIComponent(typeFilter)}`;
    try {
      const data = await apiRequest(url);
      const events = data.events || [];
      $('#events-body').innerHTML = events.map((ev, idx) => `
        <tr>
          <td class="mono">${formatDateTime(ev.created_at)}</td>
          <td>${esc(ev.event_type)}</td>
          <td>${esc(ev.source_service || '—')}</td>
          <td class="mono">${esc(ev.user_id || '—')}</td>
        </tr>
      `).join('');
      renderPagination('#events-pagination', eventsPage, data.count || 0, PAGE_SIZE, (p) => {
        eventsPage = p;
        loadEvents();
      });
    } catch (err) {
      $('#events-body').innerHTML = '<tr><td colspan="4" class="empty-cell">Failed to load events</td></tr>';
      console.error('Events error:', err);
    }
  }

  // ── Challenges ───────────────────────────────────────────────
  async function loadChallenges() {
    try {
      const data = await apiRequest('/api/admin/challenges');
      const challenges = data.challenges || [];
      const cats = [...new Set(challenges.map((c) => c.category))];
      const catSel = $('#challenge-category-filter');
      if (catSel && catSel.options.length <= 1) {
        cats.forEach((cat) => {
          const opt = document.createElement('option');
          opt.value = cat;
          opt.textContent = cat;
          catSel.appendChild(opt);
        });
      }
      $('#challenges-body').innerHTML = challenges.map((ch, idx) => `
        <tr>
          <td class="rank">${idx + 1}</td>
          <td><strong>${esc(ch.name)}</strong><div style="font-size:11px;color:var(--text-muted);margin-top:2px;">${esc(ch.description || '')}</div></td>
          <td>${esc(ch.category)}</td>
          <td>${ch.difficulty}</td>
          <td>${ch.points}</td>
          <td>—</td><td>—</td><td>—</td><td>—</td>
        </tr>
      `).join('');
    } catch (err) {
      $('#challenges-body').innerHTML = '<tr><td colspan="9" class="empty-cell">Failed to load challenges</td></tr>';
      console.error('Challenges error:', err);
    }
  }

  // ── Services ─────────────────────────────────────────────────
  async function loadServices() {
    const grid = $('#services-grid');
    grid.innerHTML = '<div class="empty-cell">Loading service health...</div>';
    try {
      const data = await apiRequest('/api/admin/services');
      $('#services-last-checked').textContent = 'Last checked: ' + new Date().toLocaleTimeString();
      const results = data.services || [];
      grid.innerHTML = results.map((s) => {
        const ok = s.status === 'up';
        return `
          <div class="service-card">
            <div class="service-header">
              <div class="service-name">${esc(s.name)}</div>
              <div class="service-status ${ok ? 'healthy' : 'unhealthy'}">
                <span class="status-dot ${ok ? 'healthy' : 'unhealthy'}"></span>
                ${ok ? 'Healthy' : 'Unreachable'}
              </div>
            </div>
            ${s.error ? `<div class="service-meta"><div class="service-meta-row"><span>Error</span><span class="service-port">${esc(s.error)}</span></div></div>` : ''}
          </div>`;
      }).join('');
    } catch (err) {
      grid.innerHTML = '<div class="empty-cell">Failed to load service health</div>';
      console.error('Services error:', err);
    }
  }

  // ── Configuration ────────────────────────────────────────────
  async function loadConfig() {
    try {
      const data = await apiRequest('/api/admin/config');
      const cfg = data.config || {};
      const rows = [];
      const add = (k, v) => rows.push(`<tr><td>${esc(k)}</td><td>${esc(String(v))}</td></tr>`);
      add('App name', cfg.app_name);
      add('Version', cfg.version);
      add('Environment', cfg.environment);
      if (cfg.features) {
        Object.entries(cfg.features).forEach(([k, v]) => add(`Feature: ${k}`, v));
      }
      $('#config-body').innerHTML = rows.join('');
    } catch (err) {
      $('#config-body').innerHTML = '<tr><td colspan="2" class="empty-cell">Failed to load configuration</td></tr>';
      console.error('Config error:', err);
    }
  }

  // ── Diagnostics ──────────────────────────────────────────────
  async function loadDiagnostics() {
    try {
      const data = await apiRequest('/api/admin/diagnostics');
      const rows = [];
      const add = (k, v, d) => rows.push(`<tr><td>${esc(k)}</td><td>${esc(String(v))}</td><td>${esc(String(d))}</td></tr>`);
      if (data.database) {
        add('Database', data.database.status, data.database.detail);
      }
      add('Service', data.service, 'admin');
      add('Version', data.version);
      add('Checked at', data.checked_at);
      $('#diagnostics-body').innerHTML = rows.join('');
    } catch (err) {
      $('#diagnostics-body').innerHTML = '<tr><td colspan="3" class="empty-cell">Failed to load diagnostics</td></tr>';
      console.error('Diagnostics error:', err);
    }
  }

  // ── Clock / Auto-refresh ─────────────────────────────────────
  function updateClock() {
    const el = $('#clock');
    if (el) el.textContent = new Date().toLocaleString('en-US', {
      weekday: 'short', year: 'numeric', month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    });
  }

  function startAutoRefresh() {
    if (autoRefreshTimer) clearInterval(autoRefreshTimer);
    autoRefreshTimer = setInterval(() => {
      if (['dashboard', 'events', 'services'].includes(currentView)) loadView(currentView);
    }, 30000);
  }

  // ── Init ─────────────────────────────────────────────────────
  function init() {
    $$('.nav-item').forEach((el) => {
      el.addEventListener('click', function (e) {
        e.preventDefault();
        switchView(this.dataset.view);
      });
    });

    const learnerSearch = $('#learner-search');
    if (learnerSearch) {
      let timeout;
      learnerSearch.addEventListener('input', () => {
        clearTimeout(timeout);
        timeout = setTimeout(() => { learnersPage = 0; loadLearners(); }, 300);
      });
    }

    const eventTypeFilter = $('#event-type-filter');
    if (eventTypeFilter) {
      eventTypeFilter.addEventListener('change', () => { eventsPage = 0; loadEvents(); });
    }

    const refreshBtn = $('#refresh-services');
    if (refreshBtn) refreshBtn.addEventListener('click', loadServices);

    const refreshDiag = $('#refresh-diagnostics');
    if (refreshDiag) refreshDiag.addEventListener('click', loadDiagnostics);

    if ($('#challenge-category-filter')) {
      $('#challenge-category-filter').addEventListener('change', loadChallenges);
    }

    loadView('dashboard');
    updateClock();
    setInterval(updateClock, 1000);
    startAutoRefresh();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
