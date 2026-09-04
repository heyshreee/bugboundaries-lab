import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { api, timeAgo } from '../api'
import { useToast } from '../App'

export default function KnowledgeBase() {
  const toast = useToast()
  const [articles, setArticles] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  const loadArticles = async () => {
    setLoading(true)
    try {
      let url = '/api/kb'
      if (search.trim()) url += `?search=${encodeURIComponent(search.trim())}`
      const data = await api(url)
      setArticles(data.articles)
    } catch (err) {
      toast(err.message, 'error')
    }
    setLoading(false)
  }

  useEffect(() => {
    loadArticles()
  }, [])

  const handleSearch = (e) => {
    e.preventDefault()
    loadArticles()
  }

  return (
    <>
      <h2>Knowledge Base</h2>
      <form className="search-row" onSubmit={handleSearch}>
        <input
          type="text"
          className="input-block"
          placeholder="Search articles..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') loadArticles() }}
        />
        <button type="submit" className="btn btn-primary">Search</button>
      </form>
      <div className="list-container">
        {loading ? (
          <div className="empty-state">Loading...</div>
        ) : articles.length === 0 ? (
          <div className="empty-state">No articles found.</div>
        ) : (
          articles.map(a => (
            <Link to={`/kb/${a.slug}`} key={a.id} className="kb-article-item" style={{ textDecoration: 'none', color: 'inherit' }}>
              <h4>{a.title}</h4>
              <div className="kb-meta">
                <span>{a.category || 'general'}</span>
                <span>{a.views || 0} views</span>
              </div>
            </Link>
          ))
        )}
      </div>
    </>
  )
}
