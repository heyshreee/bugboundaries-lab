import React from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../App'

export default function Navbar() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const handleLogout = async () => {
    await logout()
    navigate('/')
  }

  return (
    <nav>
      <Link to="/" className="nav-brand">EduSpace</Link>
      <div className="nav-links">
        <Link to="/courses">Courses</Link>
        {user?.role === 'student' && <Link to="/my-courses">My Courses</Link>}
        {user?.role === 'student' && <Link to="/grades">My Grades</Link>}
        {(user?.role === 'teacher' || user?.role === 'admin') && <Link to="/teacher">Dashboard</Link>}
        {user && <span className="nav-user">{user.email}</span>}
        {!user && <Link to="/login">Login</Link>}
        {user && <button className="nav-link-btn" onClick={handleLogout}>Logout</button>}
      </div>
    </nav>
  )
}
