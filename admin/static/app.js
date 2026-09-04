/* ================================================================
   BugBoundaries Lab — Instructor Console App
   ================================================================ */

(function () {
  'use strict';

  const API_BASE = window.location.hostname === 'admin.lab.local'
    ? 'http://lab-engine.lab.local'
    : '';

  const SERVICES = [
    { name: 'Identity',     hostname: 'identity.lab.local',     port: 3001, icon: 'ID' },
    { name: 'ShopSphere',   hostname: 'shop.lab.local',        port: 3002, icon: 'SH' },
    { name: 'Connectly',    hostname: 'social.lab.local',      port: 3020, icon: 'CO' },
    { name: 'EduSpace',     hostname: 'edu.lab.local',         port: 3021, icon: 'ED' },
    { name: 'HelpDesk',     hostname: 'support.lab.local',     port: 3022, icon: 'HD' },
    { name: 'OAuth',        hostname: 'oauth.lab.local',       port: 3010, icon: 'OA' },
    { name: 'Storage',      hostname: 'storage.lab.local',     port: 3011, icon: 'ST' },
    { name: 'Payments',     hostname: 'payments.lab.local',    port: 3012, icon: 'PA' },
    { name: 'Mail',         hostname: 'mail.lab.local',        port: 3013, icon: 'ML' },
    { name: 'Internal API', hostname: 'internal.lab.local',    port: 3014, icon: 'IN' },
  ];

  const EVENT_TYPE_COLORS = {
    'auth': 'accent',
    'shop': 'secondary',
    'connectly': 'success',
    'eduspace': 'accent',
    'helpdesk': 'warning',
    'recon': 'danger',
    'challenge': 'secondary',
  };

  const BAR_COLORS = ['accent', 'secondary', 'success', 'warning', 'danger', 'accent', 'secondary', 'success'];

  // ─── State ────────────────────────────────────────

  let currentView = 'dashboard';
  let learnersPage = 0;
  let eventsPage = 0;
  let autoRefreshTimer = null;
  const PAGE_SIZE = 20;

  // ─── DOM Helpers ──────────────────────────────────

  function $(sel) { return document.querySelector(sel); }
  function $$(sel) { return document.querySelectorAll(sel); }

  // ─── API ──────────────────────────────────────────

  async function api(path) {
    try {
      const res = await fetch(API_BASE + path, { headers: { 'Accept': 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      console.error(`API error: ${path}`, err);
      return null;
    }
  }

  async function checkServiceHealth(hostname) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`http://${hostname}/health`, {
        mode: 'no-cors',
        signal: controller.signal,
      });
      clearTimeout(timeout);
      // no-cors returns opaque response, treat as reachable
      return { status: 'healthy', latency: '—' };
    } catch {
      return { status: 'unhealthy', latency: 'timeout' };
    }
  }

  // ─── Navigation ───────────────────────────────────

  function switchView(view) {
    currentView = view;
    $$('.nav-item').forEach(el => el.classList.remove('active'));
    $(`.nav-item[data-view="${view}"]`).classList.add('active');
    $$('.view').forEach(el => el.classList.remove('active'));
    $(`#view-${view}`).classList.add('active');
    loadView(view);
  }

  function loadView(view) {
    switch (view) {
      case 'dashboard': loadDashboard(); break;
      case 'learners':  loadLearners(); break;
      case 'events':    loadEvents(); break;
      case 'challenges': loadChallenges(); break;
      case 'services':  loadServices(); break;
    }
  }

  // ─── Dashboard ────────────────────────────────────

  async function loadDashboard() {
    const data = await api('/dashboard');
    if (!data) {
      $('#stat-learners').textContent = '—';
      $('#stat-events').textContent = '—';
      $('#stat-events-today').textContent = '—';
      $('#stat-completion-rate').textContent = '—';
      return;
    }

    $('#stat-learners').textContent = data.active_learners;
    $('#stat-events').textContent = data.total_events.toLocaleString();

    // Calculate today's events from events_by_type
    // We need to load events to get today count — use a separate call
    loadTodayEvents();

    // Completion rate
    const challenges = data.challenges || [];
    let totalStarted = 0;
    let totalCompleted = 0;
    challenges.forEach(c => {
      totalStarted += (c.started || 0) + (c.completed || 0) + (c.failed || 0);
      totalCompleted += (c.completed || 0);
    });
    const rate = totalStarted > 0 ? Math.round((totalCompleted / totalStarted) * 100) : 0;
    $('#stat-completion-rate').textContent = rate + '%';
    $('#stat-completion-detail').textContent = `${totalCompleted} of ${totalStarted} attempts`;

    // Events by type chart
    renderBarChart(
      '#events-by-type-chart',
      (data.events_by_type || []).map(e => ({
        label: e.event_type,
        value: e.count,
        color: EVENT_TYPE_COLORS[e.event_type.split('.')[0]] || 'accent',
      })),
      Math.max(...(data.events_by_type || []).map(e => e.count), 1)
    );

    // Challenge completions chart
    renderBarChart(
      '#challenge-completions-chart',
      challenges.map(c => ({
        label: c.name,
        value: c.completed || 0,
        color: c.completed > 0 ? 'success' : 'muted',
      })),
      Math.max(...challenges.map(c => c.completed || 0), 1)
    );
  }

  async function loadTodayEvents() {
    const data = await api('/events?limit=500');
    if (!data || !data.events) return;

    const today = new Date().toISOString().slice(0, 10);
    const todayCount = data.events.filter(e =>
      e.created_at && e.created_at.startsWith(today)
    ).length;
    $('#stat-events-today').textContent = todayCount;
    $('#stat-events-today-date').textContent = today;
  }

  function renderBarChart(containerSel, items, maxVal) {
    const container = $(containerSel);
    if (!items.length) {
      container.innerHTML = '<div class="empty-cell">No data yet</div>';
      return;
    }

    const sorted = [...items].sort((a, b) => b.value - a.value).slice(0, 10);
    container.innerHTML = sorted.map(item => {
      const pct = maxVal > 0 ? Math.max((item.value / maxVal) * 100, 1) : 1;
      return `
        <div class="chart-bar-row">
          <div class="chart-bar-label" title="${item.label}">${item.label}</div>
          <div class="chart-bar-track">
            <div class="chart-bar-fill ${item.color}" style="width:${pct}%"></div>
          </div>
          <div class="chart-bar-count">${item.value}</div>
        </div>`;
    }).join('');
  }

  // ─── Learners ─────────────────────────────────────

  async function loadLearners() {
    const search = ($('#learner-search') || {}).value || '';
    const offset = learnersPage * PAGE_SIZE;

    const data = await api(`/learners?limit=${PAGE_SIZE}&offset=${offset}`);
    if (!data) {
      $('#learners-body').innerHTML = '<tr><td colspan="5" class="empty-cell">Failed to load learners</td></tr>';
      return;
    }

    let learners = data.learners || [];
    if (search) {
      const q = search.toLowerCase();
      learners = learners.filter(l =>
        l.name.toLowerCase().includes(q) || l.email.toLowerCase().includes(q)
      );
    }

    if (!learners.length) {
      $('#learners-body').innerHTML = '<tr><td colspan="5" class="empty-cell">No learners found</td></tr>';
      $('#learners-pagination').innerHTML = '';
      return;
    }

    $('#learners-body').innerHTML = learners.map(l => `
      <tr>
        <td><strong>${esc(l.name)}</strong></td>
        <td>${esc(l.email)}</td>
        <td>${l.total_attempts || 0}</td>
        <td>${l.completed || 0}</td>
        <td>${formatDate(l.created_at)}</td>
      </tr>
    `).join('');

    const total = data.total || 0;
    renderPagination('#learners-pagination', learnersPage, total, PAGE_SIZE, (p) => {
      learnersPage = p;
      loadLearners();
    });
  }

  // ─── Events ───────────────────────────────────────

  async function loadEvents() {
    const typeFilter = ($('#event-type-filter') || {}).value || '';
    const offset = eventsPage * PAGE_SIZE;
    let url = `/events?limit=${PAGE_SIZE}&offset=${offset}`;
    if (typeFilter) url += `&type=${encodeURIComponent(typeFilter)}`;

    const data = await api(url);
    if (!data) {
      $('#events-body').innerHTML = '<tr><td colspan="5" class="empty-cell">Failed to load events</td></tr>';
      return;
    }

    const events = data.events || [];
    $('#event-count').textContent = events.length ? `Showing ${offset + 1}–${offset + events.length}` : '';

    if (!events.length) {
      $('#events-body').innerHTML = '<tr><td colspan="5" class="empty-cell">No events found</td></tr>';
      $('#events-pagination').innerHTML = '';
      return;
    }

    let html = '';
    events.forEach((ev, idx) => {
      const rowId = `ev-${offset + idx}`;
      html += `
        <tr>
          <td><button class="expand-btn" data-target="${rowId}">+</button></td>
          <td class="mono">${formatDateTime(ev.created_at)}</td>
          <td><span class="badge badge-${getEventBadge(ev.event_type)}">${esc(ev.event_type)}</span></td>
          <td>${esc(ev.source_service || '—')}</td>
          <td class="mono">${esc(truncate(ev.user_id || '—', 12))}</td>
        </tr>
        <tr class="event-detail-row" id="${rowId}" style="display:none">
          <td colspan="5">
            <div class="event-payload">${esc(ev.payload ? JSON.stringify(ev.payload, null, 2) : 'No payload')}</div>
          </td>
        </tr>`;
    });

    $('#events-body').innerHTML = html;

    // Attach expand handlers
    $$('.expand-btn').forEach(btn => {
      btn.addEventListener('click', function () {
        const target = document.getElementById(this.dataset.target);
        const isOpen = target.style.display !== 'none';
        target.style.display = isOpen ? 'none' : 'table-row';
        this.textContent = isOpen ? '+' : '−';
        this.classList.toggle('open', !isOpen);
      });
    });

    renderPagination('#events-pagination', eventsPage, 1000, PAGE_SIZE, (p) => {
      eventsPage = p;
      loadEvents();
    });
  }

  async function loadEventTypes() {
    const data = await api('/event-types');
    if (!data || !data.event_types) return;

    const sel = $('#event-type-filter');
    const current = sel.value;
    sel.innerHTML = '<option value="">All Event Types</option>';
    data.event_types.forEach(t => {
      const opt = document.createElement('option');
      opt.value = t;
      opt.textContent = t;
      sel.appendChild(opt);
    });
    sel.value = current;
  }

  // ─── Challenges ───────────────────────────────────

  async function loadChallenges() {
    const catFilter = ($('#challenge-category-filter') || {}).value || '';
    let url = '/challenges';
    if (catFilter) url += `?category=${encodeURIComponent(catFilter)}`;

    const data = await api(url);
    if (!data) {
      $('#challenges-body').innerHTML = '<tr><td colspan="9" class="empty-cell">Failed to load challenges</td></tr>';
      return;
    }

    const challenges = data.challenges || [];

    // Also get dashboard data for completion counts
    const dash = await api('/dashboard');
    const completions = {};
    if (dash && dash.challenges) {
      dash.challenges.forEach(c => {
        completions[c.slug || c.id] = c;
      });
    }

    if (!challenges.length) {
      $('#challenges-body').innerHTML = '<tr><td colspan="9" class="empty-cell">No challenges found</td></tr>';
      return;
    }

    // Populate category filter
    const cats = [...new Set(challenges.map(c => c.category))];
    const catSel = $('#challenge-category-filter');
    if (catSel.options.length <= 1) {
      cats.forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = cat;
        catSel.appendChild(opt);
      });
    }

    // Sort by points descending for leaderboard
    const sorted = [...challenges].sort((a, b) => b.points - a.points);

    $('#challenges-body').innerHTML = sorted.map((ch, idx) => {
      const comp = completions[ch.slug] || {};
      const started = comp.started || 0;
      const completed = comp.completed || 0;
      const failed = comp.failed || 0;
      const totalAttempts = started + completed + failed;
      const rate = totalAttempts > 0 ? Math.round((completed / totalAttempts) * 100) : 0;

      return `
        <tr>
          <td class="rank">${idx + 1}</td>
          <td>
            <strong>${esc(ch.name)}</strong>
            <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">${esc(ch.description || '')}</div>
          </td>
          <td><span class="badge badge-${getCategoryBadge(ch.category)}">${esc(ch.category)}</span></td>
          <td>${renderDifficulty(ch.difficulty)}</td>
          <td><strong>${ch.points}</strong></td>
          <td>${started}</td>
          <td>${completed}</td>
          <td>${failed}</td>
          <td>
            <span class="badge ${rate >= 50 ? 'badge-success' : rate > 0 ? 'badge-warning' : 'badge-muted'}">
              ${rate}%
            </span>
          </td>
        </tr>`;
    }).join('');
  }

  // ─── Services ─────────────────────────────────────

  async function loadServices() {
    const grid = $('#services-grid');

    // Render initial cards with "checking" state
    grid.innerHTML = SERVICES.map(s => `
      <div class="service-card" id="svc-${s.name.replace(/\s/g, '').toLowerCase()}">
        <div class="service-header">
          <div class="service-name">${esc(s.name)}</div>
          <div class="service-status checking">
            <span class="status-dot checking"></span>
            Checking...
          </div>
        </div>
        <div class="service-meta">
          <div class="service-meta-row">
            <span>Hostname</span>
            <span class="service-port">${s.hostname}</span>
          </div>
          <div class="service-meta-row">
            <span>Port</span>
            <span class="service-port">${s.port}</span>
          </div>
        </div>
      </div>
    `).join('');

    $('#services-last-checked').textContent = 'Checking...';

    // Check all services in parallel
    const results = await Promise.all(
      SERVICES.map(async (s) => {
        const health = await checkServiceHealth(s.hostname);
        return { ...s, ...health };
      })
    );

    // Update cards with results
    results.forEach(s => {
      const cardId = `svc-${s.name.replace(/\s/g, '').toLowerCase()}`;
      const card = document.getElementById(cardId);
      if (!card) return;

      const statusEl = card.querySelector('.service-status');
      const dotEl = card.querySelector('.status-dot');

      statusEl.className = `service-status ${s.status}`;
      dotEl.className = `status-dot ${s.status}`;
      statusEl.innerHTML = dotEl.outerHTML + ' ' + (s.status === 'healthy' ? 'Healthy' : 'Unreachable');
    });

    const now = new Date().toLocaleTimeString();
    $('#services-last-checked').textContent = `Last checked: ${now}`;
  }

  // ─── Pagination ───────────────────────────────────

  function renderPagination(sel, currentPage, total, pageSize, onPage) {
    const totalPages = Math.ceil(total / pageSize);
    if (totalPages <= 1) {
      $(sel).innerHTML = '';
      return;
    }

    const container = $(sel);
    let html = '';

    html += `<button ${currentPage === 0 ? 'disabled' : ''} data-page="${currentPage - 1}">Prev</button>`;
    html += `<span class="page-info">Page ${currentPage + 1} of ${totalPages}</span>`;
    html += `<button ${currentPage >= totalPages - 1 ? 'disabled' : ''} data-page="${currentPage + 1}">Next</button>`;

    container.innerHTML = html;
    container.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', function () {
        if (!this.disabled) {
          onPage(parseInt(this.dataset.page, 10));
        }
      });
    });
  }

  // ─── Helpers ──────────────────────────────────────

  function esc(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = String(str);
    return div.innerHTML;
  }

  function truncate(str, len) {
    if (!str) return '';
    return str.length > len ? str.slice(0, len) + '…' : str;
  }

  function formatDate(iso) {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleDateString('en-US', {
        year: 'numeric', month: 'short', day: 'numeric',
      });
    } catch {
      return iso;
    }
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('en-US', {
        month: 'short', day: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hour12: false,
      });
    } catch {
      return iso;
    }
  }

  function getEventBadge(eventType) {
    if (!eventType) return 'muted';
    const prefix = eventType.split('.')[0];
    return EVENT_TYPE_COLORS[prefix] || 'muted';
  }

  function getCategoryBadge(cat) {
    const map = {
      'Recon': 'warning',
      'Web': 'accent',
      'API': 'secondary',
      'Chain': 'danger',
    };
    return map[cat] || 'muted';
  }

  function renderDifficulty(level) {
    let dots = '';
    for (let i = 1; i <= 5; i++) {
      const filled = i <= level;
      const cls = filled
        ? (level >= 4 ? 'filled expert' : level >= 3 ? 'filled hard' : 'filled')
        : '';
      dots += `<span class="difficulty-dot ${cls}"></span>`;
    }
    return `<div class="difficulty-dots">${dots}</div>`;
  }

  // ─── Clock ────────────────────────────────────────

  function updateClock() {
    const el = $('#clock');
    if (el) {
      el.textContent = new Date().toLocaleString('en-US', {
        weekday: 'short', year: 'numeric', month: 'short', day: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hour12: false,
      });
    }
  }

  // ─── Auto Refresh ─────────────────────────────────

  function startAutoRefresh() {
    if (autoRefreshTimer) clearInterval(autoRefreshTimer);
    autoRefreshTimer = setInterval(() => {
      if (currentView === 'events' || currentView === 'services' || currentView === 'dashboard') {
        loadView(currentView);
      }
    }, 30000);
  }

  // ─── Init ─────────────────────────────────────────

  function init() {
    // Navigation
    $$('.nav-item').forEach(el => {
      el.addEventListener('click', function (e) {
        e.preventDefault();
        switchView(this.dataset.view);
      });
    });

    // Event type filter
    const eventTypeFilter = $('#event-type-filter');
    if (eventTypeFilter) {
      eventTypeFilter.addEventListener('change', () => {
        eventsPage = 0;
        loadEvents();
      });
    }

    // Challenge category filter
    const catFilter = $('#challenge-category-filter');
    if (catFilter) {
      catFilter.addEventListener('change', () => {
        loadChallenges();
      });
    }

    // Learner search
    const learnerSearch = $('#learner-search');
    let searchTimeout;
    if (learnerSearch) {
      learnerSearch.addEventListener('input', () => {
        clearTimeout(searchTimeout);
        searchTimeout = setTimeout(() => {
          learnersPage = 0;
          loadLearners();
        }, 300);
      });
    }

    // Services refresh button
    const refreshBtn = $('#refresh-services');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', loadServices);
    }

    // Load event types for filter dropdown
    loadEventTypes();

    // Load initial view
    loadView('dashboard');

    // Start clock
    updateClock();
    setInterval(updateClock, 1000);

    // Start auto-refresh
    startAutoRefresh();
  }

  // Run on DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
