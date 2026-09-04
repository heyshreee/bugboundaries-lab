(() => {
  'use strict';

  const STORAGE_KEY = 'bb-research';
  const COLUMNS = {
    assets: ['asset', 'type', 'status', 'discovered_at', 'notes'],
    endpoints: ['method', 'path', 'parameters', 'auth_required', 'response_type', 'notes'],
    findings: ['title', 'severity', 'category', 'endpoint', 'status', 'evidence']
  };

  let state = {
    assets: [],
    endpoints: [],
    findings: [],
    notes: ''
  };

  let editingCtx = null;

  // ── Storage ──────────────────────────────────────────────────────
  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) state = { ...state, ...JSON.parse(raw) };
    } catch (e) { console.warn('Failed to load state', e); }
  }

  function save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  // ── Toast ────────────────────────────────────────────────────────
  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => { el.classList.add('fade-out'); }, 1800);
    setTimeout(() => el.remove(), 2200);
  }

  // ── Tab switching ────────────────────────────────────────────────
  window.switchTab = function (name) {
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('hidden', p.id !== 'panel-' + name));
    if (name === 'notes') renderNotesPreview();
  };

  // ── Render tables ────────────────────────────────────────────────
  function renderTable(tab) {
    const tbody = document.querySelector(`#table-${tab} tbody`);
    const empty = document.getElementById(`empty-${tab}`);
    const rows = state[tab];
    tbody.innerHTML = '';
    empty.classList.toggle('hidden', rows.length > 0);

    rows.forEach((row, idx) => {
      const tr = document.createElement('tr');
      const cols = COLUMNS[tab];

      cols.forEach(col => {
        const td = document.createElement('td');
        if (col === 'discovered_at') {
          td.textContent = row[col] ? new Date(row[col]).toLocaleString() : '—';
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
          <button class="btn-xs" onclick="editRow('${tab}',${idx})">Edit</button>
          <button class="btn-xs del" onclick="deleteRow('${tab}',${idx})">Del</button>
        </div>`;
      tr.appendChild(tdAct);
      tbody.appendChild(tr);
    });
  }

  function esc(s) { return String(s || '').replace(/[^a-zA-Z0-9_-]/g, ''); }

  // ── Add row ──────────────────────────────────────────────────────
  window.addRow = function (tab, event) {
    event.preventDefault();
    const form = event.target;
    const row = {};
    COLUMNS[tab].forEach(col => {
      row[col] = form.elements[col] ? form.elements[col].value.trim() : '';
    });
    if (tab === 'assets') row.discovered_at = new Date().toISOString();
    state[tab].push(row);
    save();
    renderTable(tab);
    form.reset();
    toast(`Added to ${tab}`);
  };

  // ── Delete row ───────────────────────────────────────────────────
  window.deleteRow = function (tab, idx) {
    if (!confirm('Delete this row?')) return;
    state[tab].splice(idx, 1);
    save();
    renderTable(tab);
    toast('Deleted');
  };

  // ── Edit row ─────────────────────────────────────────────────────
  window.editRow = function (tab, idx) {
    editingCtx = { tab, idx };
    const row = state[tab][idx];
    const cols = COLUMNS[tab];
    const body = document.getElementById('modalBody');
    body.innerHTML = '';

    cols.forEach(col => {
      const lbl = document.createElement('label');
      lbl.textContent = col.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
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
        body.appendChild(makeSelect(col, row[col], ['XSS', 'SSRF', 'IDOR', 'SQLi', 'CSRF', 'Auth Bypass', 'RCE', 'Info Disclosure', 'Business Logic', 'Other']));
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
    opts.forEach(o => {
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

  window.saveModal = function () {
    if (!editingCtx) return;
    const { tab, idx } = editingCtx;
    const body = document.getElementById('modalBody');
    const inputs = body.querySelectorAll('input, select');
    inputs.forEach(inp => { state[tab][idx][inp.name] = inp.value; });
    save();
    renderTable(tab);
    closeModal();
    toast('Row updated');
  };

  // ── Export / Import per tab ───────────────────────────────────────
  window.exportTab = function (tab) {
    downloadJson(state[tab], `bb-research-${tab}.json`);
  };

  window.importTab = function (event, tab) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const data = JSON.parse(e.target.result);
        if (!Array.isArray(data)) throw new Error('Expected array');
        state[tab] = data;
        save();
        renderTable(tab);
        toast(`Imported ${data.length} rows to ${tab}`);
      } catch (err) { alert('Invalid JSON: ' + err.message); }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  // ── Export / Import All ──────────────────────────────────────────
  window.exportAll = function () {
    downloadJson(state, 'bb-research-all.json');
  };

  window.importAll = function (event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const data = JSON.parse(e.target.result);
        state = { ...state, ...data };
        save();
        renderAll();
        toast('Imported all data');
      } catch (err) { alert('Invalid JSON: ' + err.message); }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  function downloadJson(obj, filename) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('Exported ' + filename);
  }

  // ── Notes ────────────────────────────────────────────────────────
  function loadNotes() {
    const area = document.getElementById('notes-area');
    area.value = state.notes || '';
    area.addEventListener('input', () => {
      state.notes = area.value;
      save();
      document.getElementById('notes-status').textContent = 'Saved to localStorage';
    });
  }

  window.renderNotesPreview = function () {
    const md = document.getElementById('notes-area').value;
    document.getElementById('notes-preview').innerHTML = simpleMarkdown(md);
  };

  window.exportNotes = function () {
    downloadJson({ notes: state.notes }, 'bb-research-notes.json');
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

  window.importNotes = function (event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const data = JSON.parse(e.target.result);
        state.notes = data.notes || '';
        save();
        loadNotes();
        toast('Notes imported');
      } catch (err) { alert('Invalid JSON: ' + err.message); }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  // ── Simple Markdown renderer ─────────────────────────────────────
  function simpleMarkdown(md) {
    if (!md) return '<p style="color:var(--text-muted)">Nothing to preview yet.</p>';
    let html = md
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      // code blocks
      .replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => `<pre><code>${code.trim()}</code></pre>`)
      // inline code
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      // headings
      .replace(/^##### (.+)$/gm, '<h5>$1</h5>')
      .replace(/^#### (.+)$/gm, '<h4>$1</h4>')
      .replace(/^### (.+)$/gm, '<h3>$1</h3>')
      .replace(/^## (.+)$/gm, '<h2>$1</h2>')
      .replace(/^# (.+)$/gm, '<h1>$1</h1>')
      // bold / italic
      .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      // blockquote
      .replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>')
      // links
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>')
      // images
      .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img alt="$1" src="$2" style="max-width:100%">')
      // hr
      .replace(/^---+$/gm, '<hr>')
      // unordered lists
      .replace(/^[\-\*] (.+)$/gm, '<li>$1</li>')
      // paragraphs (double newline)
      .replace(/\n\n/g, '</p><p>')
      // single newlines to <br> inside paragraphs
      .replace(/\n/g, '<br>');

    // wrap <li> groups
    html = html.replace(/(<li>.*?<\/li>(?:<br>)?)+/g, m => '<ul>' + m.replace(/<br>/g, '') + '</ul>');

    return '<p>' + html + '</p>';
  }

  // ── Render all ───────────────────────────────────────────────────
  function renderAll() {
    ['assets', 'endpoints', 'findings'].forEach(renderTable);
    loadNotes();
    renderNotesPreview();
  }

  // ── Init ─────────────────────────────────────────────────────────
  load();
  renderAll();

  // keyboard shortcut: Escape closes modal
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
  // click overlay to close
  document.getElementById('editModal').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeModal();
  });

})();
