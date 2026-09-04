import { Link } from 'react-router-dom'
import { timeAgo } from '../utils'
import CommentList from './CommentList'
import { useState } from 'react'
import { api } from '../api'

export default function PostCard({ post, user, toast, onDelete }) {
  const [showComments, setShowComments] = useState(false)
  const initial = (post.username || '?')[0].toUpperCase()
  const isOwner = user && user.id === post.user_id

  const handleDelete = async () => {
    if (!confirm('Delete this post?')) return
    try {
      await api(`/api/posts/${post.id}`, { method: 'DELETE' })
      toast('Post deleted', 'success')
      if (onDelete) onDelete()
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  return (
    <div className="card post">
      <div className="post-header">
        <Link to={`/profile/${post.user_id}`} className="post-avatar" style={{ textDecoration: 'none' }}>
          {initial}
        </Link>
        <div className="post-meta">
          <Link to={`/profile/${post.user_id}`} className="post-username">{post.username}</Link>
          <div className="post-time">{timeAgo(post.created_at)}</div>
        </div>
        {isOwner && (
          <button className="btn btn-sm btn-danger" onClick={handleDelete}>Delete</button>
        )}
      </div>
      <div className="post-content">{post.content}</div>
      {post.media_url && (
        <img className="post-media" src={post.media_url} alt="" />
      )}
      <div className="post-actions">
        <button className="post-action" onClick={() => toast('Liked!', 'success')}>
          &#9829; {post.likes_count || 0}
        </button>
        <button className="post-action" onClick={() => setShowComments(!showComments)}>
          Comments
        </button>
        <Link to={`/post/${post.id}`} className="post-action">View</Link>
      </div>
      {showComments && (
        <CommentList postId={post.id} user={user} toast={toast} />
      )}
    </div>
  )
}
