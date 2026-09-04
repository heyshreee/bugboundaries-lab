import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { api } from '../api'
import CommentList from '../components/CommentList'
import { timeAgo } from '../utils'

export default function PostDetail({ user, toast }) {
  const { id } = useParams()
  const [post, setPost] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    api(`/api/posts/${id}`)
      .then(data => { if (!cancelled) setPost(data) })
      .catch(err => { if (!cancelled) setError(err.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [id])

  if (loading) return <div className="empty-state">Loading...</div>
  if (error) return <div className="empty-state">{error}</div>
  if (!post) return null

  const initial = (post.username || '?')[0].toUpperCase()

  return (
    <>
      <div className="card post">
        <div className="post-header">
          <Link to={`/profile/${post.user_id}`} className="post-avatar" style={{ textDecoration: 'none' }}>
            {initial}
          </Link>
          <div className="post-meta">
            <Link to={`/profile/${post.user_id}`} className="post-username">{post.username}</Link>
            <div className="post-time">{timeAgo(post.created_at)}</div>
          </div>
        </div>
        <div className="post-content">{post.content}</div>
        {post.media_url && <img className="post-media" src={post.media_url} alt="" />}
        <div className="post-actions">
          <button className="post-action" onClick={() => toast('Liked!', 'success')}>
            &#9829; {post.likes_count || 0}
          </button>
          <span className="post-action">Comments</span>
        </div>
        <CommentList postId={post.id} user={user} toast={toast} />
      </div>
    </>
  )
}
