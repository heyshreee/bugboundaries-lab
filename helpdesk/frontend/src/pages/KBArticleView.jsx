import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { api } from '../api'
import { useToast } from '../App'
import KBArticle from '../components/KBArticle'

export default function KBArticleView() {
  const { slug } = useParams()
  const toast = useToast()
  const [article, setArticle] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const load = async () => {
      setLoading(true)
      try {
        const data = await api(`/api/kb/${slug}`)
        setArticle(data.article)
      } catch (err) {
        toast(err.message, 'error')
      }
      setLoading(false)
    }
    load()
  }, [slug])

  if (loading) return <div className="empty-state">Loading...</div>
  if (!article) return <div className="empty-state">Article not found.</div>

  return (
    <>
      <Link to="/kb">
        <button className="btn btn-sm">&larr; Back to articles</button>
      </Link>
      <KBArticle article={article} />
    </>
  )
}
