const API_BASE = '/api';

export async function api(path, opts = {}) {
  const url = API_BASE + path;
  const config = { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...opts };
  if (opts.body && typeof opts.body === 'object') config.body = JSON.stringify(opts.body);
  const resp = await fetch(url, config);
  const data = await resp.json();
  if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
  return data;
}

export function timeAgo(dateStr) {
  const diff = (Date.now() - new Date(dateStr).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
  if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
  if (diff < 604800) return Math.floor(diff / 86400) + 'd ago';
  return new Date(dateStr).toLocaleDateString();
}

export function formatDate(dateStr) {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleString();
}

export function isAgent(user) {
  return user && ['admin', 'agent', 'support'].includes(user.role);
}
