export default function KBArticle({ article }) {
  return (
    <div className="card" style={{ marginTop: '1rem' }}>
      <h2>{article.title}</h2>
      <div className="ticket-detail-meta">
        <span>Category: {article.category || 'general'}</span>
        <span>{article.views || 0} views</span>
        {article.author_display_name && <span>By: {article.author_display_name}</span>}
      </div>
      <div className="kb-article-content">{article.content}</div>
    </div>
  )
}
