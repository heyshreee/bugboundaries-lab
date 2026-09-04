const API_BASE = '';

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

function showModal(id) { document.getElementById(id).style.display = 'flex'; }
function hideModal(id) { document.getElementById(id).style.display = 'none'; }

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

// ─── Auth ───────────────────────────────────────────────────────────
async function checkSession() {
  try {
    const data = await api('/auth/me');
    if (data.user) {
      currentUser = data.user;
      updateNav();
    }
  } catch {
    currentUser = null;
    updateNav();
  }
}

function updateNav() {
  const navUser = document.getElementById('navUser');
  if (currentUser) {
    navUser.innerHTML = `<button class="btn btn-sm" onclick="logout()">Log out (${escapeHtml(currentUser.username)})</button>`;
  } else {
    navUser.innerHTML = `<button class="btn btn-sm" onclick="showModal('loginModal')">Log In</button> <button class="btn btn-sm btn-primary" onclick="showModal('registerModal')">Sign Up</button>`;
  }
}

async function doLogin() {
  try {
    await api('/auth/login', {
      method: 'POST',
      body: { login: document.getElementById('loginUsername').value, password: document.getElementById('loginPassword').value },
    });
    hideModal('loginModal');
    toast('Logged in', 'success');
    await checkSession();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function doRegister() {
  try {
    await api('/auth/register', {
      method: 'POST',
      body: {
        username: document.getElementById('regUsername').value,
        email: document.getElementById('regEmail').value,
        password: document.getElementById('regPassword').value,
        display_name: document.getElementById('regDisplayName').value || undefined,
      },
    });
    hideModal('registerModal');
    toast('Account created', 'success');
    await checkSession();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function logout() {
  try {
    await api('/auth/logout', { method: 'POST' });
  } catch {}
  currentUser = null;
  updateNav();
  navigate('landing');
  toast('Logged out', 'success');
}

// ─── Navigation ─────────────────────────────────────────────────────
function navigate(page, param) {
  document.querySelectorAll('.view').forEach(v => (v.style.display = 'none'));

  switch (page) {
    case 'landing':
      document.getElementById('landingView').style.display = '';
      break;
    case 'tickets':
      document.getElementById('ticketsView').style.display = '';
      loadTickets();
      break;
    case 'create':
      if (!currentUser) {
        document.getElementById('landingView').style.display = '';
        return toast('Please log in first', 'error');
      }
      document.getElementById('createView').style.display = '';
      break;
    case 'ticket':
      document.getElementById('ticketDetailView').style.display = '';
      loadTicketDetail(param);
      break;
    case 'kb':
      document.getElementById('kbView').style.display = '';
      loadKb();
      break;
  }
}

// ─── Tickets ────────────────────────────────────────────────────────
async function createTicket() {
  const subject = document.getElementById('ticketSubject').value.trim();
  const body = document.getElementById('ticketBody').value.trim();
  if (!subject || !body) return toast('Subject and description are required', 'error');

  try {
    const data = await api('/api/tickets', {
      method: 'POST',
      body: {
        subject,
        body,
        category: document.getElementById('ticketCategory').value || undefined,
        priority: document.getElementById('ticketPriority').value,
      },
    });
    document.getElementById('ticketSubject').value = '';
    document.getElementById('ticketBody').value = '';
    toast('Ticket created', 'success');
    navigate('ticket', data.ticket.id);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function loadTickets() {
  const status = document.getElementById('ticketStatusFilter').value;
  const container = document.getElementById('ticketsContainer');
  container.innerHTML = '<div class="empty-state">Loading...</div>';

  if (!currentUser) {
    container.innerHTML = '<div class="empty-state">Log in to view your tickets.</div>';
    return;
  }

  try {
    let url = '/api/tickets';
    if (status) url += `?status=${encodeURIComponent(status)}`;
    const data = await api(url);

    if (data.tickets.length === 0) {
      container.innerHTML = '<div class="empty-state">No tickets yet. Create one to get support.</div>';
      return;
    }

    container.innerHTML = data.tickets.map(t => `
      <div class="ticket-item" onclick="navigate('ticket', '${t.id}')">
        <div class="ticket-item-top">
          <div class="ticket-item-subject">${escapeHtml(t.subject)}</div>
          <div>
            ${statusBadge(t.status)}
            ${priorityBadge(t.priority)}
          </div>
        </div>
        <div class="ticket-item-meta">
          <span>#${t.id.slice(0, 8)}</span>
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

async function loadTicketDetail(id) {
  const container = document.getElementById('ticketDetail');
  container.innerHTML = '<div class="empty-state">Loading...</div>';

  try {
    const data = await api(`/api/tickets/${id}`);
    const t = data.ticket;
    const badges = `${statusBadge(t.status)} ${priorityBadge(t.priority)}`;

    let thread = data.messages.map(m => {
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
          <div>${badges}</div>
        </div>
        <div class="ticket-detail-meta">
          <span>ID: ${t.id}</span>
          <span>Category: ${escapeHtml(t.category || 'General')}</span>
          <span>Created: ${formatDate(t.created_at)}</span>
          ${t.agent_display_name ? `<span>Agent: ${escapeHtml(t.agent_display_name)}</span>` : ''}
        </div>
      </div>

      </div>

      <div class="card">
        <h3 style="margin-bottom:0.75rem">Conversation</h3>
        <div class="thread">${thread}</div>
        <form class="message-form" onsubmit="event.preventDefault(); sendMessage('${t.id}', false)">
          <textarea id="replyBody" class="input-block" rows="3" placeholder="Write a reply..."></textarea>
          <button type="submit" class="btn btn-primary">Send Reply</button>
        </form>
      </div>
    `;
  } catch (err) {
    container.innerHTML = `<div class="empty-state">Error: ${escapeHtml(err.message)}</div>`;
  }
}

async function sendMessage(id, isInternal) {
  const input = isInternal ? document.getElementById('internalBody') : document.getElementById('replyBody');
  if (!input) return;
  const body = input.value.trim();
  if (!body) return;
  try {
    await api(`/api/tickets/${id}/messages`, {
      method: 'POST',
      body: { body, message_type: isInternal ? 'internal_note' : undefined, is_internal: isInternal },
    });
    input.value = '';
    loadTicketDetail(id);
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

// ─── Init ───────────────────────────────────────────────────────────
(async function init() {
  await checkSession();
})();
