import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { api, timeAgo } from '../api'
import { useToast } from '../App'
import KBArticle from '../components/KBArticle'

export default function KBManager() {
  const toast = useToast()
  const [articles, setArticles] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [artTitle, setArtTitle] = useState('')
  const [artCategory, setArtCategory] = useState('')
  const [artSlug, setArtSlug] = useState('')
  const [artContent, setArtContent] = useState('')
  const [selectedSlug, setSelectedSlug] = useState(null)
  const [selectedArticle, setSelectedArticle] = useState(null)

  const loadArticles = async () => {
    setLoading(true)
    try {
      let url = '/kb'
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

  useEffect(() => {
    if (!selectedSlug) {
      setSelectedArticle(null)
      return
    }
    const load = async () => {
      try {
        const data = await api(`/kb/${selectedSlug}`)
        setSelectedArticle(data.article)
      } catch (err) {
        toast(err.message, 'error')
      }
    }
    load()
  }, [selectedSlug])

  const handleCreate = async (e) => {
    e.preventDefault()
    const trimmedTitle = artTitle.trim()
    const trimmedContent = artContent.trim()
    if (!trimmedTitle || !trimmedContent) {
      toast('Title and content are required', 'error')
      return
    }
    try {
      await api('/kb', {
        method: 'POST',
        body: {
          title: trimmedTitle,
          content: trimmedContent,
          category: artCategory.trim() || 'general',
          slug: artSlug.trim() || undefined,
        },
      })
      setShowForm(false)
      setArtTitle('')
      setArtContent('')
      setArtSlug('')
      setArtCategory('')
      toast('Article published', 'success')
      loadArticles()
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  if (selectedArticle) {
    return (
      <>
        <button className="btn btn-sm" onClick={() => setSelectedSlug(null)}>&larr; Back to articles</button>
        <KBArticle article={selectedArticle} />
      </>
    )
  }

  return (
    <>
      <div className="view-header">
        <h2>Knowledge Base</h2>
        <button className="btn btn-primary" onClick={() => setShowForm(!showForm)}>
          {showForm ? 'Cancel' : 'New Article'}
        </button>
      </div>

      {showForm && (
        <div className="card">
          <h3>Create Knowledge Base Article</h3>
          <form onSubmit={handleCreate}>
            <label htmlFor="artTitle">Title</label>
            <input
              type="text"
              id="artTitle"
              className="input-block"
              value={artTitle}
              onChange={e => setArtTitle(e.target.value)}
              required
            />
            <label htmlFor="artCategory">Category</label>
            <input
              type="text"
              id="artCategory"
              className="input-block"
              placeholder="e.g. billing, technical"
              value={artCategory}
              onChange={e => setArtCategory(e.target.value)}
            />
            <label htmlFor="artSlug">Slug (optional, auto-generated if blank)</label>
            <input
              type="text"
              id="artSlug"
              className="input-block"
              placeholder="my-article-slug"
              value={artSlug}
              onChange={e => setArtSlug(e.target.value)}
            />
            <label htmlFor="artContent">Content</label>
            <textarea
              id="artContent"
              className="input-block"
              rows="10"
              value={artContent}
              onChange={e => setArtContent(e.target.value)}
              required
            />
            <div className="btn-row">
              <button type="submit" className="btn btn-primary">Publish</button>
              <button type="button" className="btn" onClick={() => setShowForm(false)}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      <form className="search-row" onSubmit={e => { e.preventDefault(); loadArticles() }}>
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
            <div
              key={a.id}
              className="kb-article-item"
              onClick={() => setSelectedSlug(a.slug)}
            >
              <h4>{a.title}</h4>
              <div className="kb-meta">
                <span>{a.category || 'general'}</span>
                <span>{a.views || 0} views</span>
                <span>{timeAgo(a.created_at)}</span>
              </div>
            </div>
          ))
        )}
      </div>
    </>
  )
}
