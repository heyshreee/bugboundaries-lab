import { Link, useNavigate } from 'react-router-dom'
import { useAuth, useToast } from '../App'

export default function Navbar() {
  const { user, logout } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()

  const handleLogout = async () => {
    await logout()
    toast('Logged out', 'success')
    navigate('/')
  }

  return (
    <header className="navbar">
      <Link to="/" className="navbar-brand">
        HelpDesk <span className="brand-agent">Agent</span>
      </Link>
      <nav className="navbar-links">
        <Link to="/" className="nav-link">Dashboard</Link>
        <Link to="/open" className="nav-link">Open Tickets</Link>
        <Link to="/assigned" className="nav-link">My Assigned</Link>
        <Link to="/resolved" className="nav-link">Resolved</Link>
        <Link to="/kb" className="nav-link">Knowledge Base</Link>
      </nav>
      <div className="navbar-actions">
        <button className="btn btn-sm" onClick={handleLogout}>Log out ({user.username})</button>
      </div>
    </header>
  )
}
