const API_BASE = '/api';

let currentUser = null;

// ─── Utils ──────────────────────────────────────────────────────────
function toast(msg, type = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast ' + type;
  el.style.display = 'block';
  setTimeout(() => { el.style.display = 'none'; }, 3000);
}

async function api(path, opts = {}) {
  const url = API_BASE + path;
  const config = { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...opts };
  if (opts.body && typeof opts.body === 'object') config.body = JSON.stringify(opts.body);
  const resp = await fetch(url, config);
  const data = await resp.json();
  if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
  return data;
}

function timeAgo(dateStr) {
  const diff = (Date.now() - new Date(dateStr).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
  if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
  if (diff < 604800) return Math.floor(diff / 86400) + 'd ago';
  return new Date(dateStr).toLocaleDateString();
}

function escapeHtml(str) {
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}

function statusBadge(status) {
  return `<span class="badge badge-status-${status}">${status}</span>`;
}

function priorityBadge(priority) {
  return `<span class="badge badge-priority-${priority}">${priority}</span>`;
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleString();
}

function isAgent(user) {
  return user && ['admin', 'agent', 'support'].includes(user.role);
}

// ─── Auth gate ──────────────────────────────────────────────────────
async function checkSession() {
  try {
    const data = await api('/auth/me');
    currentUser = data.user || null;
  } catch {
    currentUser = null;
  }

  const navUser = document.getElementById('navUser');
  if (!currentUser) {
    document.body.innerHTML = `
      <div class="container" style="max-width:480px;text-align:center;padding-top:15vh">
        <h1 style="color:var(--primary)">HelpDesk Agent</h1>
        <div class="card" style="margin-top:1.5rem">
          <p style="color:var(--text-muted);margin-bottom:1rem">You must be logged in as an agent to access this console.</p>
          <a href="/"><button class="btn btn-primary btn-block">Go to HelpDesk Login</button></a>
        </div>
      </div>
    `;
    return;
  }

  if (!isAgent(currentUser)) {
    document.body.innerHTML = `
      <div class="container" style="max-width:480px;text-align:center;padding-top:15vh">
        <h1 style="color:var(--primary)">Access Denied</h1>
        <div class="card" style="margin-top:1.5rem">
          <p style="color:var(--text-muted);margin-bottom:1rem">Your account does not have agent privileges.</p>
          <button class="btn btn-block" onclick="doLogout()">Log out</button>
        </div>
      </div>
    `;
    return;
  }

  navUser.innerHTML = `<button class="btn btn-sm" onclick="doLogout()">Log out (${escapeHtml(currentUser.username)})</button>`;
  navigate('dashboard');
}

async function doLogout() {
  try { await api('/auth/logout', { method: 'POST' }); } catch {}
  currentUser = null;
  navigate('dashboard');
  checkSession();
}

// ─── Navigation ─────────────────────────────────────────────────────
function navigate(page) {
  document.querySelectorAll('.view').forEach(v => (v.style.display = 'none'));

  switch (page) {
    case 'dashboard':
      document.getElementById('dashboardView').style.display = '';
      loadDashboard();
      break;
    case 'queue':
      document.getElementById('queueView').style.display = '';
      loadQueue();
      break;
    case 'ticket':
      document.getElementById('ticketDetailView').style.display = '';
      break;
    case 'kb':
      document.getElementById('kbView').style.display = '';
      loadKb();
      break;
  }
}

// ─── Dashboard ──────────────────────────────────────────────────────
async function loadDashboard() {
  const statsEl = document.getElementById('dashboardStats');
  const recentEl = document.getElementById('recentTickets');
  const assignEl = document.getElementById('agentAssignments');

  statsEl.innerHTML = '<div class="stat-card"><div class="stat-label">Loading...</div></div>';

  try {
    const data = await api('/api/dashboard');
    const t = data.totals;

    const statItems = [
      { label: 'Total Tickets', value: t.total },
      { label: 'Open', value: data.by_status.open || 0 },
      { label: 'In Progress', value: data.by_status.in_progress || 0 },
      { label: 'Resolved', value: data.by_status.resolved || 0 },
      { label: 'Unassigned', value: t.unassigned },
    ];

    statsEl.innerHTML = statItems.map(s => `
      <div class="stat-card">
        <div class="stat-value">${s.value}</div>
        <div class="stat-label">${s.label}</div>
      </div>
    `).join('');

    if (data.recent_tickets.length === 0) {
      recentEl.innerHTML = '<div class="empty-state">No tickets yet.</div>';
    } else {
      recentEl.innerHTML = data.recent_tickets.map(rt => `
        <div class="ticket-item" onclick="openTicket('${rt.id}')">
          <div class="ticket-item-top">
            <div class="ticket-item-subject">${escapeHtml(rt.subject)}</div>
            <div>${statusBadge(rt.status)}</div>
          </div>
          <div class="ticket-item-meta">
            <span>${escapeHtml(rt.customer_name || 'Unknown')}</span>
            <span>${timeAgo(rt.created_at)}</span>
            <span>${escapeHtml(rt.priority)}</span>
          </div>
        </div>
      `).join('');
    }

    if (data.agent_assignments.length === 0) {
      assignEl.innerHTML = '<div class="empty-state">No assignments yet.</div>';
    } else {
      assignEl.innerHTML = data.agent_assignments.map(a => {
        const pct = data.totals.total ? Math.round((a.count / data.totals.total) * 100) : 0;
        return `
          <div>
            <div class="agent-assign-row">
              <span>${escapeHtml(a.username || 'Unassigned')}</span>
              <strong>${a.count}</strong>
            </div>
            <div class="agent-assign-bar"><span style="width:${pct}%"></span></div>
          </div>
        `;
      }).join('');
    }
  } catch (err) {
    statsEl.innerHTML = `<div class="empty-state">Error: ${escapeHtml(err.message)}</div>`;
  }
}

// ─── Queue ──────────────────────────────────────────────────────────
async function loadQueue() {
  const status = document.getElementById('queueStatusFilter').value;
  const priority = document.getElementById('queuePriorityFilter').value;
  const search = document.getElementById('queueSearch').value.trim();
  const container = document.getElementById('queueContainer');
  container.innerHTML = '<div class="empty-state">Loading...</div>';

  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (priority) params.set('priority', priority);
  if (search) params.set('search', search);
  const qs = params.toString() ? '?' + params.toString() : '';

  try {
    const data = await api('/api/tickets' + qs);

    if (data.tickets.length === 0) {
      container.innerHTML = '<div class="empty-state">No tickets match the current filters.</div>';
      return;
    }

    container.innerHTML = data.tickets.map(t => `
      <div class="ticket-item" onclick="openTicket('${t.id}')">
        <div class="ticket-item-top">
          <div class="ticket-item-subject">${escapeHtml(t.subject)}</div>
          <div>
            ${statusBadge(t.status)}
            ${priorityBadge(t.priority)}
          </div>
        </div>
        <div class="ticket-item-meta">
          <span>#${t.id.slice(0, 8)}</span>
          <span>Customer: ${escapeHtml(t.customer_name || 'Unknown')}</span>
          ${t.agent_name ? `<span>Agent: ${escapeHtml(t.agent_name)}</span>` : '<span style="color:var(--danger)">Unassigned</span>'}
          <span>${escapeHtml(t.category || 'General')}</span>
          <span>${timeAgo(t.created_at)}</span>
          <span>${t.message_count || 0} messages</span>
        </div>
      </div>
    `).join('');
  } catch (err) {
    container.innerHTML = `<div class="empty-state">Error: ${escapeHtml(err.message)}</div>`;
  }
}

// ─── Ticket detail ──────────────────────────────────────────────────
function openTicket(id) {
  navigate('ticket');
  loadTicketDetail(id);
}

let currentTicketId = null;
let agentList = [];

async function loadTicketDetail(id) {
  currentTicketId = id;
  const container = document.getElementById('ticketDetail');
  container.innerHTML = '<div class="empty-state">Loading...</div>';

  try {
    const [ticketData, agentsData] = await Promise.all([
      api(`/api/tickets/${id}`),
      api('/api/agents'),
    ]);
    agentList = agentsData.agents || [];
    const t = ticketData.ticket;

    const controls = `
      <div class="ticket-actions card">
        <div class="ticket-actions-title">Agent Controls</div>
        <div class="ticket-actions-row">
          <label>Status
            <select id="editStatus" class="input-block">
              <option value="open" ${t.status === 'open' ? 'selected' : ''}>Open</option>
              <option value="in_progress" ${t.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
              <option value="resolved" ${t.status === 'resolved' ? 'selected' : ''}>Resolved</option>
              <option value="closed" ${t.status === 'closed' ? 'selected' : ''}>Closed</option>
            </select>
          </label>
          <label>Priority
            <select id="editPriority" class="input-block">
              <option value="low" ${t.priority === 'low' ? 'selected' : ''}>Low</option>
              <option value="normal" ${t.priority === 'normal' ? 'selected' : ''}>Normal</option>
              <option value="high" ${t.priority === 'high' ? 'selected' : ''}>High</option>
              <option value="urgent" ${t.priority === 'urgent' ? 'selected' : ''}>Urgent</option>
            </select>
          </label>
          <label>Assigned To
            <select id="editAgent" class="input-block">
              <option value="">Unassigned</option>
              ${agentList.map(a => `<option value="${a.id}" ${t.agent_id === a.id ? 'selected' : ''}>${escapeHtml(a.username)}</option>`).join('')}
            </select>
          </label>
          <label>Category
            <input type="text" id="editCategory" class="input-block" value="${escapeHtml(t.category || '')}" placeholder="General">
          </label>
          <button class="btn btn-primary" onclick="updateTicket()">Save Changes</button>
        </div>
      </div>
    `;

    const attachments = (ticketData.attachments && ticketData.attachments.length)
      ? `<div class="ticket-detail-meta"><span>Attachments: ${ticketData.attachments.map(a => escapeHtml(a.filename)).join(', ')}</span></div>`
      : '';

    let thread = ticketData.messages.map(m => {
      const isInternal = m.is_internal;
      const initial = (m.username || '?')[0].toUpperCase();
      const typeLabel = m.message_type === 'internal_note' ? '<span class="message-type-label">Internal</span>' : '';
      return `
        <div class="message">
          <div class="message-avatar">${initial}</div>
          <div class="message-content ${isInternal ? 'internal' : ''}">
            <div class="message-header">
              <span class="message-author">${escapeHtml(m.username)}${typeLabel}</span>
              <span class="message-time">${timeAgo(m.created_at)}</span>
            </div>
            <div class="message-body">${escapeHtml(m.body)}</div>
          </div>
        </div>
      `;
    }).join('');

    if (!thread) {
      thread = '<div class="empty-state">No messages yet.</div>';
    }

    container.innerHTML = `
      <div class="ticket-detail-card card">
        <div class="ticket-detail-header">
          <h3>${escapeHtml(t.subject)}</h3>
          <div>${statusBadge(t.status)} ${priorityBadge(t.priority)}</div>
        </div>
        <div class="ticket-detail-meta">
          <span>ID: ${t.id}</span>
          <span>Customer: ${escapeHtml(t.customer_display_name || t.customer_name || 'Unknown')}</span>
          ${t.agent_name ? `<span>Agent: ${escapeHtml(t.agent_name)}</span>` : '<span>Unassigned</span>'}
          <span>Category: ${escapeHtml(t.category || 'General')}</span>
          <span>Created: ${formatDate(t.created_at)}</span>
          <span>Updated: ${timeAgo(t.updated_at)}</span>
        </div>
        ${attachments}
        <div class="message-body">${escapeHtml(t.body)}</div>
      </div>

      ${controls}

      <div class="card">
        <h3 style="margin-bottom:0.75rem">Conversation</h3>
        <div class="thread">${thread}</div>

        <form class="message-form" onsubmit="event.preventDefault(); sendReply()">
          <textarea id="replyBody" class="input-block" rows="3" placeholder="Send a reply to the customer..."></textarea>
          <button type="submit" class="btn btn-primary">Send Reply</button>
        </form>

        <form class="message-form" onsubmit="event.preventDefault(); sendInternal()">
          <textarea id="internalBody" class="input-block" rows="2" placeholder="Add an internal note (not visible to customer)..."></textarea>
          <button type="submit" class="btn">Add Internal Note</button>
        </form>
      </div>
    `;
  } catch (err) {
    container.innerHTML = `<div class="empty-state">Error: ${escapeHtml(err.message)}</div>`;
  }
}

async function updateTicket() {
  if (!currentTicketId) return;
  try {
    await api(`/api/tickets/${currentTicketId}`, {
      method: 'PUT',
      body: {
        status: document.getElementById('editStatus').value,
        priority: document.getElementById('editPriority').value,
        assigned_to: document.getElementById('editAgent').value || null,
        category: document.getElementById('editCategory').value || null,
      },
    });
    toast('Ticket updated', 'success');
    loadTicketDetail(currentTicketId);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function sendReply() {
  const input = document.getElementById('replyBody');
  const body = input.value.trim();
  if (!body) return;
  try {
    await api(`/api/tickets/${currentTicketId}/messages`, {
      method: 'POST',
      body: { body, message_type: 'agent_reply', is_internal: false },
    });
    input.value = '';
    loadTicketDetail(currentTicketId);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function sendInternal() {
  const input = document.getElementById('internalBody');
  const body = input.value.trim();
  if (!body) return;
  try {
    await api(`/api/tickets/${currentTicketId}/messages`, {
      method: 'POST',
      body: { body, message_type: 'internal_note', is_internal: true },
    });
    input.value = '';
    loadTicketDetail(currentTicketId);
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ─── Knowledge Base ─────────────────────────────────────────────────
async function loadKb() {
  const search = document.getElementById('kbSearch').value.trim();
  const list = document.getElementById('kbList');
  const article = document.getElementById('kbArticle');
  article.style.display = 'none';
  list.style.display = '';
  list.innerHTML = '<div class="empty-state">Loading...</div>';

  try {
    let url = '/api/kb';
    if (search) url += `?search=${encodeURIComponent(search)}`;
    const data = await api(url);

    if (data.articles.length === 0) {
      list.innerHTML = '<div class="empty-state">No articles found.</div>';
      return;
    }

    list.innerHTML = data.articles.map(a => `
      <div class="kb-article-item" onclick="openArticle('${a.slug}')">
        <h4>${escapeHtml(a.title)}</h4>
        <div class="kb-meta">
          <span>${escapeHtml(a.category || 'general')}</span>
          <span>${a.views || 0} views</span>
          <span>${timeAgo(a.created_at)}</span>
        </div>
      </div>
    `).join('');
  } catch (err) {
    list.innerHTML = `<div class="empty-state">Error: ${escapeHtml(err.message)}</div>`;
  }
}

async function openArticle(slug) {
  const list = document.getElementById('kbList');
  const article = document.getElementById('kbArticle');
  list.style.display = 'none';
  article.style.display = '';
  article.innerHTML = '<div class="empty-state">Loading...</div>';

  try {
    const data = await api(`/api/kb/${slug}`);
    const a = data.article;
    article.innerHTML = `
      <button class="btn btn-sm" onclick="closeArticle()">&larr; Back to articles</button>
      <div class="card" style="margin-top:1rem">
        <h2>${escapeHtml(a.title)}</h2>
        <div class="ticket-detail-meta">
          <span>Category: ${escapeHtml(a.category || 'general')}</span>
          <span>${a.views || 0} views</span>
          ${a.author_display_name ? `<span>By: ${escapeHtml(a.author_display_name)}</span>` : ''}
        </div>
        <div class="kb-article-content">${escapeHtml(a.content)}</div>
      </div>
    `;
  } catch (err) {
    article.innerHTML = `<div class="empty-state">Error: ${escapeHtml(err.message)}</div>`;
  }
}

function closeArticle() {
  document.getElementById('kbArticle').style.display = 'none';
  document.getElementById('kbList').style.display = '';
}

function showCreateArticle() {
  document.getElementById('createArticleForm').style.display = '';
}

function cancelCreateArticle() {
  document.getElementById('createArticleForm').style.display = 'none';
}

async function createArticle() {
  const title = document.getElementById('artTitle').value.trim();
  const content = document.getElementById('artContent').value.trim();
  if (!title || !content) return toast('Title and content are required', 'error');

  try {
    await api('/api/kb', {
      method: 'POST',
      body: {
        title,
        content,
        category: document.getElementById('artCategory').value.trim() || 'general',
        slug: document.getElementById('artSlug').value.trim() || undefined,
      },
    });
    cancelCreateArticle();
    document.getElementById('artTitle').value = '';
    document.getElementById('artContent').value = '';
    document.getElementById('artSlug').value = '';
    toast('Article published', 'success');
    loadKb();
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ─── Init ───────────────────────────────────────────────────────────
(async function init() {
  await checkSession();
})();
