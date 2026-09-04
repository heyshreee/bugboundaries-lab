import { Link } from 'react-router-dom'

export default function UserCard({ user: u, onClick }) {
  if (onClick) {
    return (
      <div className="card" style={{ cursor: 'pointer' }} onClick={onClick}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div className="post-avatar">{(u.username || '?')[0].toUpperCase()}</div>
          <div>
            <div style={{ fontWeight: 600 }}>{u.username}</div>
            {u.display_name && <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{u.display_name}</div>}
          </div>
        </div>
      </div>
    )
  }
  return (
    <Link to={`/profile/${u.id}`} className="card" style={{ cursor: 'pointer', textDecoration: 'none', color: 'inherit' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        <div className="post-avatar">{(u.username || '?')[0].toUpperCase()}</div>
        <div>
          <div style={{ fontWeight: 600 }}>{u.username}</div>
          {u.display_name && <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{u.display_name}</div>}
        </div>
      </div>
    </Link>
  )
}
