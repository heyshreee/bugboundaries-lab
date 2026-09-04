import { Link } from 'react-router-dom'
import { useAuth } from '../App'

export default function Navbar() {
  const { user, cartCount, logout } = useAuth();

  return (
    <header className="header">
      <div className="container">
        <Link to="/" className="logo">ShopSphere</Link>
        <nav className="nav">
          <Link to="/?category=electronics">Electronics</Link>
          <Link to="/?category=software">Software</Link>
          <Link to="/?category=services">Services</Link>
        </nav>
        <div className="header-actions">
          <Link to="/cart" className="btn btn-outline">Cart ({cartCount})</Link>
          {user ? (
            <div className="user-menu">
              <span className="user-display">Hi, {user.display_name || user.username}</span>
              <Link to="/orders" className="btn btn-outline">Orders</Link>
              <button onClick={logout} className="btn btn-outline">Logout</button>
            </div>
          ) : (
            <div className="auth-buttons">
              <Link to="/login" className="btn btn-outline">Login</Link>
              <Link to="/register" className="btn btn-primary">Register</Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
