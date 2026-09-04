import React, { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { api } from './api'
import Navbar from './components/Navbar'
import Toast from './components/Toast'
import Landing from './pages/Landing'
import Login from './pages/Login'
import Register from './pages/Register'
import CourseCatalog from './pages/CourseCatalog'
import CourseDetail from './pages/CourseDetail'
import MyCourses from './pages/MyCourses'
import AssignmentDetail from './pages/AssignmentDetail'
import Grades from './pages/Grades'
import TeacherDashboard from './pages/TeacherDashboard'

export const AuthContext = createContext(null)
export const ToastContext = createContext(null)

export function useAuth() { return useContext(AuthContext) }
export function useToast() { return useContext(ToastContext) }

export function ProtectedRoute({ children, roles }) {
  const { user } = useAuth()
  if (!user) return <Navigate to="/login" replace />
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />
  return children
}

export default function App() {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [toasts, setToasts] = useState([])

  const addToast = useCallback((message, type = 'info') => {
    const id = Date.now()
    setToasts(prev => [...prev, { id, message, type }])
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 4000)
  }, [])

  const checkAuth = useCallback(async () => {
    try {
      const data = await api('/auth/me')
      setUser(data.user)
    } catch {
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { checkAuth() }, [checkAuth])

  const login = async (email, password) => {
    await api('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })
    await checkAuth()
  }

  const register = async (email, name, password, role) => {
    await api('/auth/register', { method: 'POST', body: JSON.stringify({ email, name, password, role }) })
    await checkAuth()
  }

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' })
    setUser(null)
  }

  if (loading) return <div className="empty-state">Loading...</div>

  return (
    <AuthContext.Provider value={{ user, login, register, logout }}>
      <ToastContext.Provider value={{ addToast }}>
        <BrowserRouter>
          <div id="app">
            <Navbar />
            <main>
              <Routes>
                <Route path="/" element={<Landing />} />
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Register />} />
                <Route path="/courses" element={<CourseCatalog />} />
                <Route path="/courses/:id" element={<CourseDetail />} />
                <Route path="/my-courses" element={<ProtectedRoute roles={['student']}><MyCourses /></ProtectedRoute>} />
                <Route path="/assignments/:id" element={<ProtectedRoute><AssignmentDetail /></ProtectedRoute>} />
                <Route path="/grades" element={<ProtectedRoute roles={['student']}><Grades /></ProtectedRoute>} />
                <Route path="/teacher" element={<ProtectedRoute roles={['teacher', 'admin']}><TeacherDashboard /></ProtectedRoute>} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </main>
            <Toast toasts={toasts} />
          </div>
        </BrowserRouter>
      </ToastContext.Provider>
    </AuthContext.Provider>
  )
}
