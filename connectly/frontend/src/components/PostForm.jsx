import { useState } from 'react'
import { api } from '../api'

export default function PostForm({ user, toast, onCreated }) {
  const [content, setContent] = useState('')
  const [mediaUrl, setMediaUrl] = useState('')
  const [isPublic, setIsPublic] = useState(true)
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!content.trim()) return toast('Content required', 'error')
    setLoading(true)
    try {
      await api('/api/posts', {
        method: 'POST',
        body: {
          content: content.trim(),
          media_url: mediaUrl.trim() || undefined,
          is_public: isPublic,
        },
      })
      setContent('')
      setMediaUrl('')
      toast('Posted!', 'success')
      if (onCreated) onCreated()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="card">
      <form className="create-post" onSubmit={handleSubmit}>
        <textarea
          placeholder="What's on your mind?"
          rows="3"
          value={content}
          onChange={e => setContent(e.target.value)}
        />
        <div className="create-post-actions">
          <input
            type="text"
            placeholder="Media URL (optional)"
            className="input-sm"
            value={mediaUrl}
            onChange={e => setMediaUrl(e.target.value)}
          />
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={isPublic}
              onChange={e => setIsPublic(e.target.checked)}
            /> Public
          </label>
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? 'Posting...' : 'Post'}
          </button>
        </div>
      </form>
    </div>
  )
}
