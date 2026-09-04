import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api'
import PostCard from '../components/PostCard'
import UserCard from '../components/UserCard'

export default function Explore({ user, toast }) {
  const [searchParams] = useSearchParams()
  const q = searchParams.get('q') || ''
  const [users, setUsers] = useState([])
  const [posts, setPosts] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!q) { setUsers([]); setPosts([]); return }
    let cancelled = false
    setLoading(true)
    setError('')
    api(`/api/search?q=${encodeURIComponent(q)}`)
      .then(data => {
        if (!cancelled) { setUsers(data.users); setPosts(data.posts) }
      })
      .catch(err => { if (!cancelled) setError(err.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [q])

  if (!q) return <div className="empty-state">Use the search bar above to find users and posts.</div>
  if (loading) return <div className="empty-state">Searching...</div>
  if (error) return <div className="empty-state">{error}</div>

  let html = null
  if (users.length === 0 && posts.length === 0) {
    html = <div className="empty-state">No results found.</div>
  } else {
    html = (
      <>
        {users.length > 0 && (
          <>
            <h3 style={{ marginBottom: '0.75rem' }}>Users</h3>
            {users.map(u => <UserCard key={u.id} user={u} />)}
          </>
        )}
        {posts.length > 0 && (
          <>
            <h3 style={{ margin: '1rem 0 0.75rem' }}>Posts</h3>
            {posts.map(p => <PostCard key={p.id} post={p} user={user} toast={toast} />)}
          </>
        )}
      </>
    )
  }

  return (
    <>
      <h2>Results for &quot;{q}&quot;</h2>
      {html}
    </>
  )
}
