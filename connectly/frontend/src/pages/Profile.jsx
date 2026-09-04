import { useState, useEffect, useCallback } from 'react'
import { useParams } from 'react-router-dom'
import { api } from '../api'
import PostCard from '../components/PostCard'

export default function Profile({ user, toast }) {
  const { userId } = useParams()
  const [profile, setProfile] = useState(null)
  const [posts, setPosts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadProfile = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [userData, postData] = await Promise.all([
        api(`/api/users/${userId}`),
        api(`/api/users/${userId}/posts`),
      ])
      setProfile(userData)
      setPosts(postData.posts)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => { loadProfile() }, [loadProfile])

  const handleFollow = async () => {
    try {
      await api(`/api/users/${userId}/follow`, { method: 'POST' })
      toast('Following!', 'success')
      loadProfile()
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  if (loading) return <div className="empty-state">Loading...</div>
  if (error) return <div className="empty-state">{error}</div>
  if (!profile) return null

  const initial = (profile.username || '?')[0].toUpperCase()
  const isSelf = user && user.id === profile.id

  return (
    <>
      <div className="card">
        <div className="profile-header-inner">
          <div className="profile-avatar">{initial}</div>
          <div className="profile-info">
            <h2>{profile.username}</h2>
            {profile.display_name && <p style={{ color: 'var(--text-muted)' }}>{profile.display_name}</p>}
            {profile.bio && <p style={{ marginTop: '0.5rem' }}>{profile.bio}</p>}
            <div className="profile-stats">
              <span><strong>{profile.posts_count}</strong> posts</span>
              <span><strong>{profile.followers_count}</strong> followers</span>
              <span><strong>{profile.following_count}</strong> following</span>
            </div>
            <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.5rem' }}>
              {user && !isSelf && (
                <button className="btn btn-sm btn-primary" onClick={handleFollow}>Follow</button>
              )}
            </div>
          </div>
        </div>
      </div>
      {posts.length === 0 ? (
        <div className="empty-state">No posts yet.</div>
      ) : (
        posts.map(p => (
          <PostCard key={p.id} post={p} user={user} toast={toast} onDelete={loadProfile} />
        ))
      )}
    </>
  )
}
