import { createContext, useContext, useState, useCallback } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { api } from './api'
import Navbar from './components/Navbar'
import Toast from './components/Toast'
import Landing from './pages/Landing'
import Login from './pages/Login'
import Register from './pages/Register'
import Tickets from './pages/Tickets'
import TicketView from './pages/TicketView'
import NewTicket from './pages/NewTicket'
import KnowledgeBase from './pages/KnowledgeBase'
import KBArticleView from './pages/KBArticleView'

export const AuthContext = createContext(null)
export const ToastContext = createContext(null)

export function useAuth() { return useContext(AuthContext) }
export function useToast() { return useContext(ToastContext) }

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

  const login = useCallback(async (login, password) => {
    await api('/auth/login', { method: 'POST', body: { login, password } });
    await checkSession();
  }, [checkSession])

  const register = useCallback(async (username, email, password, display_name) => {
    await api('/auth/register', { method: 'POST', body: { username, email, password, display_name: display_name || undefined } });
    await checkSession();
  }, [checkSession])

  const logout = useCallback(async () => {
    try { await api('/auth/logout', { method: 'POST' }); } catch {}
    setUser(null);
  }, [])

  // Check session on mount
  if (!userLoaded) {
    checkSession();
    return null;
  }

  return (
    <AuthContext.Provider value={{ user, login, register, logout }}>
      <ToastContext.Provider value={showToast}>
        <BrowserRouter>
          <Navbar />
          <main className="container">
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/tickets" element={<Tickets />} />
              <Route path="/tickets/new" element={<NewTicket />} />
              <Route path="/tickets/:id" element={<TicketView />} />
              <Route path="/kb" element={<KnowledgeBase />} />
              <Route path="/kb/:slug" element={<KBArticleView />} />
              <Route path="*" element={<Navigate to="/" />} />
            </Routes>
          </main>
          {toast && <Toast msg={toast.msg} type={toast.type} />}
        </BrowserRouter>
      </ToastContext.Provider>
    </AuthContext.Provider>
  )
}
