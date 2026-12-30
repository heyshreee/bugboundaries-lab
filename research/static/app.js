(() => {
  'use strict';

  const API_BASE = '';
  const COLUMNS = {
    assets: ['asset', 'type', 'status', 'discovered_at', 'notes'],
    endpoints: ['method', 'path', 'parameters', 'auth_required', 'response_type', 'notes'],
    findings: ['title', 'severity', 'category', 'endpoint', 'status', 'evidence'],
  };

  let state = {
    assets: [],
    endpoints: [],
    findings: [],
    notes: '',
  };

  let editingCtx = null;
  let csrfToken = null;

  // ── API ──────────────────────────────────────────────────────
  async function apiRequest(path, options = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...options.headers,
    };
    // CSRF token for state-changing requests
    const method = (options.method || 'GET').toUpperCase();
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && csrfToken) {
      headers['X-CSRF-Token'] = csrfToken;
    }

    const res = await fetch(`${API_BASE}${path}`, {
      credentials: 'include',
      headers,
      ...options,
    });

    if (res.status === 401) {
      throw new Error('AUTH_REQUIRED');
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    if (res.status === 204) return null;
    return await res.json();
  }

  async function fetchCsrfToken() {
    try {
      const data = await apiRequest('/api/research/csrf-token', { method: 'GET' });
      // research server exposes /api/research/csrf-token? No — it exposes /csrf-token.
    } catch (e) {}
    // Fallback: the session-services expose /csrf-token at root.
    try {
      const data = await apiRequest('/csrf-token');
      csrfToken = data && data.csrfToken ? data.csrfToken : null;
    } catch (e) {
      csrfToken = null;
    }
  }

  // ── Storage (API-backed) ─────────────────────────────────────
  async function load() {
    try {
      const [assets, endpoints, findings, notes] = await Promise.all([
        apiRequest('/api/research/assets'),
        apiRequest('/api/research/endpoints'),
        apiRequest('/api/research/findings'),
        apiRequest('/api/research/notes'),
      ]);
      state.assets = (assets && assets.rows) || [];
      state.endpoints = (endpoints && endpoints.rows) || [];
      state.findings = (findings && findings.rows) || [];
      state.notes = (notes && notes.content !== undefined) ? notes.content : '';
    } catch (e) {
      if (e.message === 'AUTH_REQUIRED') {
        showAuthNeeded();
      } else {
        console.warn('Failed to load research state', e);
      }
    }
  }

  function showAuthNeeded() {
    document.querySelectorAll('.panel').forEach((p) => (p.style.display = 'none'));
    const main = document.querySelector('main');
    const existing = document.getElementById('auth-needed');
    if (!existing) {
      const div = document.createElement('div');
      div.id = 'auth-needed';
      div.className = 'empty-state';
      div.style.textAlign = 'center';
      div.innerHTML = `
        <h2>Research Workspace</h2>
        <p>You must be signed in to use the Research Workspace.</p>
        <p>Log in at <a href="http://identity.lab.local" target="_blank">identity.lab.local</a>, then refresh this page.</p>
      `;
      main.appendChild(div);
    }
  }

  async function persist(tab, row) {
    const data = await apiRequest(`/api/research/${tab}`, {
      method: 'POST',
      body: JSON.stringify(row),
    });
    return data && data.row ? data.row : null;
  }

  async function updateRow(tab, id, changes) {
    await apiRequest(`/api/research/${tab}/${id}`, {
      method: 'PUT',
      body: JSON.stringify(changes),
    });
  }

  async function removeRow(tab, id) {
    await apiRequest(`/api/research/${tab}/${id}`, { method: 'DELETE' });
  }

  async function saveNotes() {
    const area = document.getElementById('notes-area');
    await apiRequest('/api/research/notes', {
      method: 'PUT',
      body: JSON.stringify({ content: area.value }),
    });
    document.getElementById('notes-status').textContent = 'Saved';
  }

  async function loadNotes() {
    const area = document.getElementById('notes-area');
    area.value = state.notes || '';
    area.addEventListener('input', () => {
      state.notes = area.value;
      saveNotes();
    });
  }

  // ── Toast ────────────────────────────────────────────────────
  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.classList.add('fade-out'), 1800);
    setTimeout(() => el.remove(), 2200);
  }

  // ── Tab switching ────────────────────────────────────────────
  window.switchTab = function (name) {
    document.querySelectorAll('.tab').forEach((t) =>
      t.classList.toggle('active', t.dataset.tab === name)
    );
    document.querySelectorAll('.panel').forEach((p) =>
      p.classList.toggle('hidden', p.id !== 'panel-' + name)
    );
    if (name === 'notes') renderNotesPreview();
  };

  // ── Render tables ────────────────────────────────────────────
  function renderTable(tab) {
    const tbody = document.querySelector(`#table-${tab} tbody`);
    const empty = document.getElementById(`empty-${tab}`);
    const rows = state[tab];
    tbody.innerHTML = '';
    empty.classList.toggle('hidden', rows.length > 0);

    rows.forEach((row) => {
      const tr = document.createElement('tr');
      const cols = COLUMNS[tab];

      cols.forEach((col) => {
        const td = document.createElement('td');
        if (col === 'discovered_at') {
          td.textContent = row[col]
            ? new Date(row[col]).toLocaleString()
            : '—';
        } else if (col === 'severity') {
          td.innerHTML = `<span class="badge-sev ${esc(row[col])}">${esc(row[col])}</span>`;
        } else if (col === 'status' && tab === 'findings') {
          td.innerHTML = `<span class="badge-status ${esc(row[col])}">${esc(row[col])}</span>`;
        } else if (col === 'status' && tab === 'assets') {
          td.innerHTML = `<span class="badge-status ${esc(row[col])}">${esc(row[col])}</span>`;
        } else if (col === 'method') {
          td.innerHTML = `<span class="badge-method ${esc(row[col])}">${esc(row[col])}</span>`;
        } else if (col === 'auth_required') {
          td.textContent = row[col] === 'yes' ? 'Yes' : row[col] === 'no' ? 'No' : 'Unknown';
        } else {
          td.textContent = row[col] || '—';
          td.title = row[col] || '';
        }
        tr.appendChild(td);
      });

      const tdAct = document.createElement('td');
      tdAct.innerHTML = `
        <div class="cell-actions">
          <button class="btn-xs" onclick="editRow('${tab}', '${escId(row.id)}')">Edit</button>
          <button class="btn-xs del" onclick="deleteRow('${tab}', '${escId(row.id)}')">Del</button>
        </div>`;
      tr.appendChild(td);
      tbody.appendChild(tr);
    });
  }

  function escId(id) {
    return String(id).replace(/'/g, "\\'");
  }

  function esc(s) {
    return String(s || '').replace(/[^a-zA-Z0-9_-]/g, '');
  }

  // ── Add row ──────────────────────────────────────────────────
  window.addRow = async function (tab, event) {
    event.preventDefault();
    const form = event.target;
    const row = {};
    COLUMNS[tab].forEach((col) => {
      row[col] = form.elements[col] ? form.elements[col].value.trim() : '';
    });
    if (tab === 'assets') row.discovered_at = new Date().toISOString();

    try {
      const created = await persist(tab, row);
      if (created) {
        state[tab].push(created);
        renderTable(tab);
        form.reset();
        toast(`Added to ${tab}`);
      }
    } catch (e) {
      alert('Failed to save: ' + e.message);
    }
  };

  // ── Delete row ───────────────────────────────────────────────
  window.deleteRow = async function (tab, id) {
    if (!confirm('Delete this row?')) return;
    try {
      await removeRow(tab, id);
      state[tab] = state[tab].filter((r) => String(r.id) !== id);
      renderTable(tab);
      toast('Deleted');
    } catch (e) {
      alert('Failed to delete: ' + e.message);
    }
  };

  // ── Edit row ─────────────────────────────────────────────────
  window.editRow = function (tab, id) {
    const row = state[tab].find((r) => String(r.id) === id);
    if (!row) return;
    editingCtx = { tab, id };
    const body = document.getElementById('modalBody');
    body.innerHTML = '';

    COLUMNS[tab].forEach((col) => {
      const lbl = document.createElement('label');
      lbl.textContent = col.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      body.appendChild(lbl);

      if (col === 'type') {
        body.appendChild(makeSelect(col, row[col], ['subdomain', 'ip', 'url', 'port']));
      } else if (col === 'status' && tab === 'assets') {
        body.appendChild(makeSelect(col, row[col], ['live', 'dead', 'unknown']));
      } else if (col === 'status' && tab === 'findings') {
        body.appendChild(makeSelect(col, row[col], ['open', 'fixed', 'false-positive']));
      } else if (col === 'severity') {
        body.appendChild(makeSelect(col, row[col], ['Critical', 'High', 'Medium', 'Low', 'Info']));
      } else if (col === 'category') {
        body.appendChild(
          makeSelect(col, row[col], [
            'XSS', 'SSRF', 'IDOR', 'SQLi', 'CSRF', 'Auth Bypass', 'RCE', 'Info Disclosure', 'Business Logic', 'Other',
          ])
        );
      } else if (col === 'method') {
        body.appendChild(makeSelect(col, row[col], ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']));
      } else if (col === 'auth_required') {
        body.appendChild(makeSelect(col, row[col], ['yes', 'no', 'unknown']));
      } else {
        const inp = document.createElement('input');
        inp.name = col;
        inp.value = row[col] || '';
        inp.placeholder = col.replace(/_/g, ' ');
        body.appendChild(inp);
      }
    });

    document.getElementById('editModal').classList.remove('hidden');
  };

  function makeSelect(name, value, opts) {
    const sel = document.createElement('select');
    sel.name = name;
    opts.forEach((o) => {
      const option = document.createElement('option');
      option.value = o;
      option.textContent = o.charAt(0).toUpperCase() + o.slice(1);
      option.selected = o === value;
      sel.appendChild(option);
    });
    return sel;
  }

  window.closeModal = function () {
    document.getElementById('editModal').classList.add('hidden');
    editingCtx = null;
  };

  window.saveModal = async function () {
    if (!editingCtx) return;
    const { tab, id } = editingCtx;
    const body = document.getElementById('modalBody');
    const inputs = body.querySelectorAll('input, select');
    const changes = {};
    inputs.forEach((inp) => {
      changes[inp.name] = inp.value;
    });
    try {
      await updateRow(tab, id, changes);
      const idx = state[tab].findIndex((r) => String(r.id) === id);
      if (idx !== -1) {
        state[tab][idx] = { ...state[tab][idx], ...changes };
      }
      renderTable(tab);
      closeModal();
      toast('Row updated');
    } catch (e) {
      alert('Failed to update: ' + e.message);
    }
  };

  // ── Export / Import per tab ──────────────────────────────────
  window.exportTab = async function (tab) {
    try {
      const data = await apiRequest(`/api/research/${tab}`);
      const blob = new Blob([JSON.stringify(data && data.rows ? data.rows : [], null, 2)], {
        type: 'application/json',
      });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `bb-research-${tab}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast(`Exported ${tab}`);
    } catch (e) {
      alert('Export failed: ' + e.message);
    }
  };

  window.importTab = async function (event, tab) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = JSON.parse(e.target.result);
        if (!Array.isArray(data)) throw new Error('Expected array');
        for (const row of data) {
          await persist(tab, row);
        }
        await load();
        renderTable(tab);
        toast(`Imported ${data.length} rows to ${tab}`);
      } catch (err) {
        alert('Invalid JSON: ' + err.message);
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  // ── Export / Import All ──────────────────────────────────────
  window.exportAll = async function () {
    try {
      const data = await apiRequest('/api/research/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'bb-research-all.json';
      a.click();
      URL.revokeObjectURL(a.href);
      toast('Exported all data');
    } catch (e) {
      alert('Export failed: ' + e.message);
    }
  };

  window.importAll = async function (event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = JSON.parse(e.target.result);
        await apiRequest('/api/research/import', {
          method: 'POST',
          body: JSON.stringify(data),
        });
        await load();
        renderAll();
        toast('Imported all data');
      } catch (err) {
        alert('Invalid JSON: ' + err.message);
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  // ── Notes ────────────────────────────────────────────────────
  window.renderNotesPreview = function () {
    const md = document.getElementById('notes-area').value;
    document.getElementById('notes-preview').innerHTML = simpleMarkdown(md);
  };

  window.exportNotes = async function () {
    try {
      const data = await apiRequest('/api/research/notes');
      const blob = new Blob([JSON.stringify({ notes: data && data.content ? data.content : '' }, null, 2)], {
        type: 'application/json',
      });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'bb-research-notes.json';
      a.click();
      URL.revokeObjectURL(a.href);
      toast('Exported notes.json');
    } catch (e) {
      alert('Export failed: ' + e.message);
    }
  };

  window.downloadNotesMd = function () {
    const blob = new Blob([state.notes || ''], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'bb-research-notes.md';
    a.click();
    URL.revokeObjectURL(a.href);
    toast('Exported notes.md');
  };

  window.importNotes = async function (event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = JSON.parse(e.target.result);
        await saveNotes();
        state.notes = data.notes || '';
        loadNotes();
        renderNotesPreview();
        toast('Notes imported');
      } catch (err) {
        alert('Invalid JSON: ' + err.message);
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  function sanitizeUrl(url) {
    const trimmed = String(url || '').trim();
    if (/^https?:\/\//i.test(trimmed) || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
      return trimmed.replace(/"/g, '&quot;');
    }
    return '#';
  }

  // ── Simple Markdown renderer ─────────────────────────────────
  function simpleMarkdown(md) {
    if (!md) return '<p style="color:var(--text-muted)">Nothing to preview yet.</p>';
    let html = md
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => `<pre><code>${code.trim()}</code></pre>`)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/^##### (.+)$/gm, '<h5>$1</h5>')
      .replace(/^#### (.+)$/gm, '<h4>$1</h4>')
      .replace(/^### (.+)$/gm, '<h3>$1</h3>')
      .replace(/^## (.+)$/gm, '<h2>$1</h2>')
      .replace(/^# (.+)$/gm, '<h1>$1</h1>')
      .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>')
      .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, src) => `<img alt="${alt.replace(/"/g, '&quot;')}" src="${sanitizeUrl(src)}" style="max-width:100%">`)
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, text, href) => `<a href="${sanitizeUrl(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`)
      .replace(/^---+$/gm, '<hr>')
      .replace(/^[\-\*] (.+)$/gm, '<li>$1</li>')
      .replace(/\n\n/g, '</p><p>')
      .replace(/\n/g, '<br>');
    html = html.replace(/(<li>.*?<\/li>(?:<br>)?)+/g, (m) => '<ul>' + m.replace(/<br>/g, '') + '</ul>');
    return '<p>' + html + '</p>';
  }

  // ── Render all ───────────────────────────────────────────────
  function renderAll() {
    ['assets', 'endpoints', 'findings'].forEach(renderTable);
    loadNotes();
    renderNotesPreview();
  }

  // ── Init ─────────────────────────────────────────────────────
  async function init() {
    await fetchCsrfToken();
    await load();
    renderAll();

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });
    document.getElementById('editModal').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeModal();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
