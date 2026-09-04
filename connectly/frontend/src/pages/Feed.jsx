import { useState, useEffect, useCallback } from 'react'
import { api } from '../api'
import PostCard from '../components/PostCard'
import PostForm from '../components/PostForm'

export default function Feed({ user, toast }) {
  const [posts, setPosts] = useState([])
  const [pagination, setPagination] = useState({ page: 1, pages: 1 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadFeed = useCallback(async (page = 1) => {
    setLoading(true)
    setError('')
    try {
      const data = await api(`/api/posts?page=${page}&limit=10`)
      setPosts(data.posts)
      setPagination(data.pagination)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { loadFeed(1) }, [loadFeed])

  return (
    <>
      <PostForm user={user} toast={toast} onCreated={() => loadFeed(1)} />
      {loading ? (
        <div className="empty-state">Loading...</div>
      ) : error ? (
        <div className="empty-state">Error: {error}</div>
      ) : posts.length === 0 ? (
        <div className="empty-state">No posts yet. Be the first to post!</div>
      ) : (
        <>
          {posts.map(p => (
            <PostCard key={p.id} post={p} user={user} toast={toast} onDelete={() => loadFeed(pagination.page)} />
          ))}
          <Pagination pag={pagination} onPage={loadFeed} />
        </>
      )}
    </>
  )
}

function Pagination({ pag, onPage }) {
  if (pag.pages <= 1) return null
  const buttons = []
  if (pag.page > 1) buttons.push(<button key="prev" onClick={() => onPage(pag.page - 1)}>Prev</button>)
  for (let i = 1; i <= pag.pages; i++) {
    buttons.push(
      <button key={i} className={i === pag.page ? 'active' : ''} onClick={() => onPage(i)}>{i}</button>
    )
  }
  if (pag.page < pag.pages) buttons.push(<button key="next" onClick={() => onPage(pag.page + 1)}>Next</button>)
  return <div className="pagination">{buttons}</div>
}
