import { createContext, useContext, useState, useCallback } from 'react'
import { BrowserRouter, Routes, Route, Navigate, Link } from 'react-router-dom'
import { api, isAgent } from './api'
import Navbar from './components/Navbar'
import Toast from './components/Toast'
import Dashboard from './pages/Dashboard'
import OpenTickets from './pages/OpenTickets'
import MyAssigned from './pages/MyAssigned'
import Resolved from './pages/Resolved'
import TicketDetailPage from './pages/TicketDetail'
import KBManager from './pages/KBManager'

export const AuthContext = createContext(null)
export const ToastContext = createContext(null)

export function useAuth() { return useContext(AuthContext) }
export function useToast() { return useContext(ToastContext) }

function AccessDenied({ user, onLogout }) {
  if (!user) {
    return (
      <div className="container" style={{ maxWidth: 480, textAlign: 'center', paddingTop: '15vh' }}>
        <h1 style={{ color: 'var(--primary)' }}>HelpDesk Agent</h1>
        <div className="card" style={{ marginTop: '1.5rem' }}>
          <p style={{ color: 'var(--text-muted)', marginBottom: '1rem' }}>
            You must be logged in as an agent to access this console.
          </p>
          <Link to="/"><button className="btn btn-primary btn-block">Go to HelpDesk Login</button></Link>
        </div>
      </div>
    )
  }
  return (
    <div className="container" style={{ maxWidth: 480, textAlign: 'center', paddingTop: '15vh' }}>
      <h1 style={{ color: 'var(--primary)' }}>Access Denied</h1>
      <div className="card" style={{ marginTop: '1.5rem' }}>
        <p style={{ color: 'var(--text-muted)', marginBottom: '1rem' }}>
          Your account does not have agent privileges.
        </p>
        <button className="btn btn-block" onClick={onLogout}>Log out</button>
      </div>
    </div>
  )
}

export default function App() {
  const [user, setUser] = useState(null)
  const [userLoaded, setUserLoaded] = useState(false)
  const [toast, setToast] = useState(null)

  const showToast = useCallback((msg, type = '') => {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 3000)
  }, [])

  const checkSession = useCallback(async () => {
    try {
      const data = await api('/auth/me');
      setUser(data.user || null);
    } catch {
      setUser(null);
    }
    setUserLoaded(true);
  }, [])

  const logout = useCallback(async () => {
    try { await api('/auth/logout', { method: 'POST' }); } catch {}
    setUser(null);
  }, [])

  if (!userLoaded) {
    checkSession();
    return null;
  }

  if (!user || !isAgent(user)) {
    return <AccessDenied user={user} onLogout={logout} />
  }

  return (
    <AuthContext.Provider value={{ user, logout }}>
      <ToastContext.Provider value={showToast}>
        <BrowserRouter>
          <Navbar />
          <main className="container">
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/open" element={<OpenTickets />} />
              <Route path="/assigned" element={<MyAssigned />} />
              <Route path="/resolved" element={<Resolved />} />
              <Route path="/tickets/:id" element={<TicketDetailPage />} />
              <Route path="/kb" element={<KBManager />} />
              <Route path="*" element={<Navigate to="/" />} />
            </Routes>
          </main>
          {toast && <Toast msg={toast.msg} type={toast.type} />}
        </BrowserRouter>
      </ToastContext.Provider>
    </AuthContext.Provider>
  )
}
