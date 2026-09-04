import { Link } from 'react-router-dom'
import { useAuth } from '../App'

export default function Landing() {
  const { user } = useAuth()

  return (
    <div className="hero">
      <h1>HelpDesk</h1>
      <p>Support that actually helps. Open a ticket or browse our knowledge base.</p>
      <div className="hero-actions">
        <Link to={user ? '/tickets/new' : '/login'}>
          <button className="btn btn-primary btn-lg">Create a Ticket</button>
        </Link>
        <Link to="/kb">
          <button className="btn btn-secondary btn-lg">Browse Knowledge Base</button>
        </Link>
      </div>
    </div>
  )
}
