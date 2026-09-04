import { useState, useEffect, useCallback } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { api } from './api'
import Navbar from './components/Navbar'
import Toast from './components/Toast'
import Feed from './pages/Feed'
import Profile from './pages/Profile'
import Explore from './pages/Explore'
import Notifications from './pages/Notifications'
import Messages from './pages/Messages'
import PostDetail from './pages/PostDetail'
import AuthModal from './components/AuthModal'

export default function App() {
  const [user, setUser] = useState(null)
  const [toasts, setToasts] = useState([])
  const [showLogin, setShowLogin] = useState(false)
  const [showRegister, setShowRegister] = useState(false)

  const toast = useCallback((msg, type = '') => {
    const id = Date.now()
    setToasts(prev => [...prev, { id, msg, type }])
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 3000)
  }, [])

  const checkSession = useCallback(async () => {
    try {
      const data = await api('/auth/me')
      if (data.user) setUser(data.user)
    } catch {
      setUser(null)
    }
  }, [])

  useEffect(() => { checkSession() }, [checkSession])

  const handleLogin = async (username, password) => {
    await api('/auth/login', { method: 'POST', body: { username, password } })
    setShowLogin(false)
    toast('Logged in', 'success')
    await checkSession()
  }

  const handleRegister = async (username, email, password, display_name) => {
    await api('/auth/register', {
      method: 'POST',
      body: { username, email, password, display_name: display_name || undefined },
    })
    setShowRegister(false)
    toast('Account created', 'success')
    await checkSession()
  }

  const handleLogout = async () => {
    try { await api('/auth/logout', { method: 'POST' }) } catch {}
    setUser(null)
    toast('Logged out', 'success')
  }

  return (
    <>
      <Navbar user={user} onLogout={handleLogout} onLogin={() => setShowLogin(true)} toast={toast} />
      <main className="container">
        {!user ? (
          <section className="hero">
            <h1>Connectly</h1>
            <p>Share, connect, and engage with the community.</p>
            <div className="hero-actions">
              <button className="btn btn-primary btn-lg" onClick={() => setShowLogin(true)}>Log In</button>
              <button className="btn btn-lg" onClick={() => setShowRegister(true)}>Sign Up</button>
            </div>
          </section>
        ) : (
          <Routes>
            <Route path="/" element={<Feed user={user} toast={toast} />} />
            <Route path="/post/:id" element={<PostDetail user={user} toast={toast} />} />
            <Route path="/profile/:userId" element={<Profile user={user} toast={toast} />} />
            <Route path="/explore" element={<Explore user={user} toast={toast} />} />
            <Route path="/notifications" element={<Notifications user={user} toast={toast} />} />
            <Route path="/messages" element={<Messages user={user} toast={toast} />} />
            <Route path="/messages/:userId" element={<Messages user={user} toast={toast} />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        )}
      </main>
      <div className="toast-container">
        {toasts.map(t => <Toast key={t.id} msg={t.msg} type={t.type} />)}
      </div>
      {showLogin && (
        <AuthModal
          type="login"
          onSubmit={handleLogin}
          onClose={() => setShowLogin(false)}
          switchTo={() => { setShowLogin(false); setShowRegister(true) }}
        />
      )}
      {showRegister && (
        <AuthModal
          type="register"
          onSubmit={handleRegister}
          onClose={() => setShowRegister(false)}
          switchTo={() => { setShowRegister(false); setShowLogin(true) }}
        />
      )}
    </>
  )
}
