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
      <Link to="/" className="navbar-brand">HelpDesk</Link>
      <nav className="navbar-links">
        <Link to="/tickets" className="nav-link">My Tickets</Link>
        <Link to="/tickets/new" className="nav-link">New Ticket</Link>
        <Link to="/kb" className="nav-link">Knowledge Base</Link>
      </nav>
      <div className="navbar-actions">
        {user ? (
          <button className="btn btn-sm" onClick={handleLogout}>Log out ({user.username})</button>
        ) : (
          <>
            <Link to="/login"><button className="btn btn-sm">Log In</button></Link>
            <Link to="/register"><button className="btn btn-sm btn-primary">Sign Up</button></Link>
          </>
        )}
      </div>
    </header>
  )
}
