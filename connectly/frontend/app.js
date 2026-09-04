const API_BASE = '';

let currentUser = null;
let currentPage = 1;
let currentConversationUser = null;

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

function avatarHtml(user, size = 40) {
  const letter = (user.username || '?')[0].toUpperCase();
  return `<div class="post-avatar" style="width:${size}px;height:${size}px;font-size:${size / 2.5}px">${letter}</div>`;
}

function showModal(id) { document.getElementById(id).style.display = 'flex'; }
function hideModal(id) { document.getElementById(id).style.display = 'none'; }

// ─── Auth ───────────────────────────────────────────────────────────
async function checkSession() {
  try {
    const data = await api('/auth/me');
    if (data.user) {
      currentUser = data.user;
      updateNav();
      showApp();
    }
  } catch {
    currentUser = null;
  }
}

function updateNav() {
  const navUser = document.getElementById('navUser');
  const btnMessages = document.getElementById('btnMessages');
  const btnNotif = document.getElementById('btnNotifications');
  const createPostCard = document.getElementById('createPostCard');

  if (currentUser) {
    navUser.innerHTML = `<span style="cursor:pointer" onclick="navigate('profile', '${currentUser.id}')">${currentUser.username}</span>`;
    btnMessages.style.display = '';
    btnNotif.style.display = '';
    createPostCard.style.display = '';
  } else {
    navUser.innerHTML = `<button class="btn btn-sm" onclick="showModal('loginModal')">Log In</button>`;
    btnMessages.style.display = 'none';
    btnNotif.style.display = 'none';
    createPostCard.style.display = 'none';
  }
}

function showApp() {
  document.getElementById('heroSection').style.display = 'none';
  document.getElementById('appContent').style.display = '';
}

function hideApp() {
  document.getElementById('heroSection').style.display = '';
  document.getElementById('appContent').style.display = 'none';
}

async function doLogin() {
  try {
    await api('/auth/login', {
      method: 'POST',
      body: { username: document.getElementById('loginUsername').value, password: document.getElementById('loginPassword').value },
    });
    hideModal('loginModal');
    toast('Logged in', 'success');
    await checkSession();
    loadFeed();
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
    loadFeed();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function doLogout() {
  try {
    await api('/auth/logout', { method: 'POST' });
  } catch {}
  currentUser = null;
  updateNav();
  hideApp();
  navigate('feed');
}

// ─── Navigation ─────────────────────────────────────────────────────
function navigate(page, param) {
  document.querySelectorAll('.view').forEach(v => (v.style.display = 'none'));
  if (currentUser) showApp();

  switch (page) {
    case 'feed': loadFeed(); break;
    case 'profile': loadProfile(param); break;
    case 'search': loadSearch(param); break;
    case 'messages': loadConversations(); break;
    case 'conversation': loadConversation(param); break;
    case 'notifications': loadNotifications(); break;
  }
}

// ─── Feed ───────────────────────────────────────────────────────────
async function loadFeed(page = 1) {
  currentPage = page;
  const container = document.getElementById('postsContainer');
  container.innerHTML = '<div class="empty-state">Loading...</div>';
  document.getElementById('feedView').style.display = '';
  document.getElementById('profileView').style.display = 'none';
  document.getElementById('searchView').style.display = 'none';
  document.getElementById('messagesView').style.display = 'none';
  document.getElementById('conversationView').style.display = 'none';
  document.getElementById('notificationsView').style.display = 'none';

  try {
    const data = await api(`/api/posts?page=${page}&limit=10`);
    if (data.posts.length === 0) {
      container.innerHTML = '<div class="empty-state">No posts yet. Be the first to post!</div>';
      document.getElementById('pagination').innerHTML = '';
      return;
    }
    container.innerHTML = data.posts.map(renderPost).join('');
    renderPagination(data.pagination);
  } catch (err) {
    container.innerHTML = `<div class="empty-state">Error: ${err.message}</div>`;
  }
}

function renderPost(post) {
  const initial = (post.username || '?')[0].toUpperCase();
  const showDelete = currentUser && currentUser.id === post.user_id;
  return `
    <div class="card post" data-post-id="${post.id}">
      <div class="post-header">
        <div class="post-avatar" onclick="navigate('profile','${post.user_id}')" style="cursor:pointer">${initial}</div>
        <div class="post-meta">
          <div class="post-username" onclick="navigate('profile','${post.user_id}')">${post.username}</div>
          <div class="post-time">${timeAgo(post.created_at)}</div>
        </div>
        ${showDelete ? `<button class="btn btn-sm btn-danger" onclick="deletePost('${post.id}')">Delete</button>` : ''}
      </div>
      <div class="post-content">${escapeHtml(post.content)}</div>
      ${post.media_url ? `<img class="post-media" src="${escapeHtml(post.media_url)}" alt="">` : ''}
      <div class="post-actions">
        <button class="post-action" onclick="toggleLike('${post.id}')">&#9829; ${post.likes_count || 0}</button>
        <button class="post-action" onclick="loadPostComments('${post.id}')">Comments</button>
      </div>
      <div id="comments-${post.id}" class="comments-section" style="display:none"></div>
    </div>
  `;
}

function renderPagination(pag) {
  const el = document.getElementById('pagination');
  if (pag.pages <= 1) { el.innerHTML = ''; return; }
  let html = '';
  if (pag.page > 1) html += `<button onclick="loadFeed(${pag.page - 1})">Prev</button>`;
  for (let i = 1; i <= pag.pages; i++) {
    html += `<button class="${i === pag.page ? 'active' : ''}" onclick="loadFeed(${i})">${i}</button>`;
  }
  if (pag.page < pag.pages) html += `<button onclick="loadFeed(${pag.page + 1})">Next</button>`;
  el.innerHTML = html;
}

function escapeHtml(str) {
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}

// ─── Create / Delete Post ──────────────────────────────────────────
async function createPost() {
  const content = document.getElementById('postContent').value.trim();
  if (!content) return toast('Content required', 'error');
  try {
    await api('/api/posts', {
      method: 'POST',
      body: {
        content,
        media_url: document.getElementById('postMediaUrl').value.trim() || undefined,
        is_public: document.getElementById('postPublic').checked,
      },
    });
    document.getElementById('postContent').value = '';
    document.getElementById('postMediaUrl').value = '';
    toast('Posted!', 'success');
    loadFeed(1);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function deletePost(id) {
  if (!confirm('Delete this post?')) return;
  try {
    await api(`/api/posts/${id}`, { method: 'DELETE' });
    toast('Post deleted', 'success');
    loadFeed(currentPage);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function toggleLike(postId) {
  toast('Liked!', 'success');
}

// ─── Comments ──────────────────────────────────────────────────────
async function loadPostComments(postId) {
  const el = document.getElementById(`comments-${postId}`);
  if (el.style.display !== 'none') { el.style.display = 'none'; return; }
  el.style.display = '';
  try {
    const data = await api(`/api/posts/${postId}/comments`);
    let html = data.comments.map(c => `
      <div class="comment">
        <div class="comment-avatar">${(c.username || '?')[0].toUpperCase()}</div>
        <div class="comment-body">
          <span class="comment-author">${c.username}</span>
          <span>${escapeHtml(c.content)}</span>
          <div class="comment-time">${timeAgo(c.created_at)}</div>
        </div>
      </div>
    `).join('');
    if (currentUser) {
      html += `
        <div class="comment-form">
          <input type="text" id="commentInput-${postId}" placeholder="Write a comment..." onkeydown="if(event.key==='Enter')submitComment('${postId}')">
          <button class="btn btn-sm btn-primary" onclick="submitComment('${postId}')">Post</button>
        </div>
      `;
    }
    el.innerHTML = html;
  } catch (err) {
    el.innerHTML = `<div class="empty-state">${err.message}</div>`;
  }
}

async function submitComment(postId) {
  const input = document.getElementById(`commentInput-${postId}`);
  const content = input.value.trim();
  if (!content) return;
  try {
    await api(`/api/posts/${postId}/comments`, { method: 'POST', body: { content } });
    input.value = '';
    loadPostComments(postId);
    document.getElementById(`comments-${postId}`).style.display = '';
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ─── Profile ───────────────────────────────────────────────────────
async function loadProfile(userId) {
  document.getElementById('feedView').style.display = 'none';
  document.getElementById('profileView').style.display = '';
  document.getElementById('searchView').style.display = 'none';
  document.getElementById('messagesView').style.display = 'none';
  document.getElementById('conversationView').style.display = 'none';
  document.getElementById('notificationsView').style.display = 'none';

  const header = document.getElementById('profileHeader');
  const posts = document.getElementById('profilePosts');
  header.innerHTML = '<div class="empty-state">Loading...</div>';
  posts.innerHTML = '';

  try {
    const user = await api(`/api/users/${userId}`);
    const initial = (user.username || '?')[0].toUpperCase();
    const isSelf = currentUser && currentUser.id === user.id;
    const followBtn = currentUser && !isSelf
      ? `<button class="btn btn-sm btn-primary" onclick="followUser('${user.id}')">Follow</button>`
      : '';
    const logoutBtn = isSelf ? `<button class="btn btn-sm" onclick="doLogout()">Log Out</button>` : '';

    header.innerHTML = `
      <div class="profile-header-inner">
        <div class="profile-avatar">${initial}</div>
        <div class="profile-info">
          <h2>${user.username}</h2>
          ${user.display_name ? `<p style="color:var(--text-muted)">${escapeHtml(user.display_name)}</p>` : ''}
          ${user.bio ? `<p style="margin-top:0.5rem">${escapeHtml(user.bio)}</p>` : ''}
          <div class="profile-stats">
            <span><strong>${user.posts_count}</strong> posts</span>
            <span><strong>${user.followers_count}</strong> followers</span>
            <span><strong>${user.following_count}</strong> following</span>
          </div>
          <div style="margin-top:0.75rem;display:flex;gap:0.5rem">${followBtn}${logoutBtn}</div>
        </div>
      </div>
    `;

    const postData = await api(`/api/users/${userId}/posts`);
    if (postData.posts.length === 0) {
      posts.innerHTML = '<div class="empty-state">No posts yet.</div>';
    } else {
      posts.innerHTML = postData.posts.map(renderPost).join('');
    }
  } catch (err) {
    header.innerHTML = `<div class="empty-state">${err.message}</div>`;
  }
}

async function followUser(userId) {
  try {
    await api(`/api/users/${userId}/follow`, { method: 'POST' });
    toast('Following!', 'success');
    loadProfile(userId);
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ─── Search ─────────────────────────────────────────────────────────
function handleSearch(e) {
  if (e.key === 'Enter') {
    const q = e.target.value.trim();
    if (q) navigate('search', q);
  }
}

async function loadSearch(q) {
  document.getElementById('feedView').style.display = 'none';
  document.getElementById('profileView').style.display = 'none';
  document.getElementById('searchView').style.display = '';
  document.getElementById('messagesView').style.display = 'none';
  document.getElementById('conversationView').style.display = 'none';
  document.getElementById('notificationsView').style.display = 'none';

  document.getElementById('searchTitle').textContent = `Results for "${q}"`;
  const container = document.getElementById('searchResults');
  container.innerHTML = '<div class="empty-state">Searching...</div>';

  try {
    const data = await api(`/api/search?q=${encodeURIComponent(q)}`);
    let html = '';
    if (data.users.length > 0) {
      html += '<h3 style="margin-bottom:0.75rem">Users</h3>';
      html += data.users.map(u => `
        <div class="card" style="cursor:pointer" onclick="navigate('profile','${u.id}')">
          <div style="display:flex;align-items:center;gap:0.75rem">
            <div class="post-avatar">${(u.username || '?')[0].toUpperCase()}</div>
            <div>
              <div style="font-weight:600">${u.username}</div>
              ${u.display_name ? `<div style="font-size:0.85rem;color:var(--text-muted)">${escapeHtml(u.display_name)}</div>` : ''}
            </div>
          </div>
        </div>
      `).join('');
    }
    if (data.posts.length > 0) {
      html += '<h3 style="margin:1rem 0 0.75rem">Posts</h3>';
      html += data.posts.map(renderPost).join('');
    }
    if (!html) html = '<div class="empty-state">No results found.</div>';
    container.innerHTML = html;
  } catch (err) {
    container.innerHTML = `<div class="empty-state">${err.message}</div>`;
  }
}

// ─── Messages ──────────────────────────────────────────────────────
async function loadConversations() {
  if (!currentUser) return toast('Log in first', 'error');
  document.getElementById('feedView').style.display = 'none';
  document.getElementById('profileView').style.display = 'none';
  document.getElementById('searchView').style.display = 'none';
  document.getElementById('messagesView').style.display = '';
  document.getElementById('conversationView').style.display = 'none';
  document.getElementById('notificationsView').style.display = 'none';

  const container = document.getElementById('messagesList');
  try {
    const data = await api('/api/messages');
    if (data.conversations.length === 0) {
      container.innerHTML = '<div class="empty-state">No conversations yet.</div>';
      return;
    }
    container.innerHTML = data.conversations.map(c => `
      <div class="message-item card" onclick="navigate('conversation','${c.other_user_id}')">
        <div class="post-avatar" style="width:36px;height:36px;font-size:0.9rem">${(c.username || '?')[0].toUpperCase()}</div>
        <div style="flex:1">
          <div style="font-weight:600">${c.username}</div>
          <div class="message-preview">${escapeHtml(c.content).substring(0, 60)}</div>
        </div>
        <div class="message-time">${timeAgo(c.created_at)}</div>
      </div>
    `).join('');
  } catch (err) {
    container.innerHTML = `<div class="empty-state">${err.message}</div>`;
  }
}

async function loadConversation(userId) {
  if (!currentUser) return;
  document.getElementById('feedView').style.display = 'none';
  document.getElementById('profileView').style.display = 'none';
  document.getElementById('searchView').style.display = 'none';
  document.getElementById('messagesView').style.display = 'none';
  document.getElementById('conversationView').style.display = '';
  document.getElementById('notificationsView').style.display = 'none';

  currentConversationUser = userId;
  try {
    const userData = await api(`/api/users/${userId}`);
    document.getElementById('conversationTitle').textContent = userData.username;

    const data = await api(`/api/messages/${userId}`);
    const container = document.getElementById('conversationMessages');
    container.innerHTML = data.messages.map(m => {
      const isSent = m.sender_id === currentUser.id;
      return `
        <div class="msg-bubble ${isSent ? 'msg-sent' : 'msg-received'}">
          ${escapeHtml(m.content)}
          <div class="msg-time">${timeAgo(m.created_at)}</div>
        </div>
      `;
    }).join('');
    container.scrollTop = container.scrollHeight;
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function sendMessage() {
  if (!currentConversationUser) return;
  const input = document.getElementById('messageInput');
  const content = input.value.trim();
  if (!content) return;
  try {
    await api('/api/messages', {
      method: 'POST',
      body: { receiver_id: currentConversationUser, content },
    });
    input.value = '';
    loadConversation(currentConversationUser);
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ─── Notifications ──────────────────────────────────────────────────
async function loadNotifications() {
  if (!currentUser) return;
  document.getElementById('feedView').style.display = 'none';
  document.getElementById('profileView').style.display = 'none';
  document.getElementById('searchView').style.display = 'none';
  document.getElementById('messagesView').style.display = 'none';
  document.getElementById('conversationView').style.display = 'none';
  document.getElementById('notificationsView').style.display = '';

  const container = document.getElementById('notificationsList');
  try {
    const data = await api('/api/notifications');
    const badge = document.getElementById('notifBadge');
    if (data.unread_count > 0) {
      badge.textContent = data.unread_count;
      badge.style.display = '';
    } else {
      badge.style.display = 'none';
    }

    if (data.notifications.length === 0) {
      container.innerHTML = '<div class="empty-state">No notifications yet.</div>';
      return;
    }

    const icons = { comment: '&#128172;', follow: '&#128100;', message: '&#9993;' };
    container.innerHTML = data.notifications.map(n => `
      <div class="notif-item ${n.is_read ? '' : 'unread'}">
        <div class="notif-icon">${icons[n.type] || '&#128276;'}</div>
        <div class="notif-text">${escapeHtml(n.content)}</div>
        <div class="notif-time">${timeAgo(n.created_at)}</div>
      </div>
    `).join('');
  } catch (err) {
    container.innerHTML = `<div class="empty-state">${err.message}</div>`;
  }
}

// ─── Init ──────────────────────────────────────────────────────────
(async function init() {
  await checkSession();
  if (currentUser) loadFeed();
})();
