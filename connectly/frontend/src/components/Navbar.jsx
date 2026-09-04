import { Link, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { api } from '../api'

export default function Navbar({ user, onLogout, onLogin, toast }) {
  const [searchVal, setSearchVal] = useState('')
  const navigate = useNavigate()

  const handleSearch = (e) => {
    if (e.key === 'Enter') {
      const q = searchVal.trim()
      if (q) {
        navigate(`/explore?q=${encodeURIComponent(q)}`)
        setSearchVal('')
      }
    }
  }

  return (
    <header className="navbar">
      <Link to="/" className="navbar-brand">Connectly</Link>
      <div className="navbar-center">
        <input
          type="text"
          placeholder="Search posts and users..."
          className="search-bar"
          value={searchVal}
          onChange={e => setSearchVal(e.target.value)}
          onKeyDown={handleSearch}
        />
      </div>
      <div className="navbar-actions">
        {user ? (
          <>
            <Link to={`/profile/${user.id}`} className="nav-user-link">{user.username}</Link>
            <Link to="/messages" className="btn btn-sm">Messages</Link>
            <Link to="/notifications" className="btn btn-sm btn-icon">
              <span>&#128276;</span>
            </Link>
          </>
        ) : (
          <button className="btn btn-sm btn-primary" onClick={onLogin}>Log In</button>
        )}
      </div>
    </header>
  )
}
