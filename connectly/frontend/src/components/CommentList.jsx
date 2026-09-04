import { useState, useEffect } from 'react'
import { api } from '../api'
import { timeAgo } from '../utils'

export default function CommentList({ postId, user, toast }) {
  const [comments, setComments] = useState([])
  const [loading, setLoading] = useState(true)
  const [input, setInput] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    api(`/api/posts/${postId}/comments`)
      .then(data => { if (!cancelled) setComments(data.comments) })
      .catch(err => { if (!cancelled) setError(err.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [postId])

  const handleSubmit = async (e) => {
    e.preventDefault()
    const content = input.trim()
    if (!content) return
    try {
      await api(`/api/posts/${postId}/comments`, { method: 'POST', body: { content } })
      setInput('')
      const data = await api(`/api/posts/${postId}/comments`)
      setComments(data.comments)
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  if (loading) return <div className="comments-section"><div className="empty-state">Loading...</div></div>
  if (error) return <div className="comments-section"><div className="empty-state">{error}</div></div>

  return (
    <div className="comments-section">
      {comments.map(c => (
        <div className="comment" key={c.id}>
          <div className="comment-avatar">{(c.username || '?')[0].toUpperCase()}</div>
          <div className="comment-body">
            <span className="comment-author">{c.username}</span>
            <span>{c.content}</span>
            <div className="comment-time">{timeAgo(c.created_at)}</div>
          </div>
        </div>
      ))}
      {user && (
        <form className="comment-form" onSubmit={handleSubmit}>
          <input
            type="text"
            placeholder="Write a comment..."
            value={input}
            onChange={e => setInput(e.target.value)}
          />
          <button type="submit" className="btn btn-sm btn-primary">Post</button>
        </form>
      )}
    </div>
  )
}
