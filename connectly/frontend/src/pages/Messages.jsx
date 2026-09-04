import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { api } from '../api'
import { timeAgo } from '../utils'
import MessageThread from '../components/MessageThread'

export default function Messages({ user, toast }) {
  const { userId } = useParams()
  const [conversations, setConversations] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [otherUser, setOtherUser] = useState(null)

  useEffect(() => {
    if (userId) {
      api(`/api/users/${userId}`).then(setOtherUser).catch(() => {})
      return
    }
    let cancelled = false
    setLoading(true)
    api('/api/messages')
      .then(data => { if (!cancelled) setConversations(data.conversations) })
      .catch(err => { if (!cancelled) setError(err.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [userId])

  if (userId) {
    return (
      <>
        <div className="conversation-header">
          <Link to="/messages" className="btn btn-sm">&larr; Back</Link>
          <h3>{otherUser?.username || '...'}</h3>
        </div>
        <MessageThread userId={userId} currentUser={user} toast={toast} />
      </>
    )
  }

  if (loading) return <div className="empty-state">Loading...</div>
  if (error) return <div className="empty-state">{error}</div>

  return (
    <>
      <h2>Messages</h2>
      {conversations.length === 0 ? (
        <div className="empty-state">No conversations yet.</div>
      ) : (
        conversations.map(c => (
          <Link
            key={c.other_user_id}
            to={`/messages/${c.other_user_id}`}
            className="message-item card"
            style={{ textDecoration: 'none', color: 'inherit' }}
          >
            <div className="post-avatar" style={{ width: 36, height: 36, fontSize: '0.9rem' }}>
              {(c.username || '?')[0].toUpperCase()}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600 }}>{c.username}</div>
              <div className="message-preview">{c.content?.substring(0, 60)}</div>
            </div>
            <div className="message-time">{timeAgo(c.created_at)}</div>
          </Link>
        ))
      )}
    </>
  )
}
