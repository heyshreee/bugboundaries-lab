import { useState, useEffect, createContext, useContext, useCallback } from 'react'
import { Routes, Route, useNavigate } from 'react-router-dom'
import { apiGet, apiPost } from './api'
import Navbar from './components/Navbar'
import Toast from './components/Toast'
import Home from './pages/Home'
import Login from './pages/Login'
import Register from './pages/Register'
import Cart from './pages/Cart'
import Orders from './pages/Orders'

const AuthContext = createContext(null);
export function useAuth() { return useContext(AuthContext); }

const ToastContext = createContext(null);
export function useToast() { return useContext(ToastContext); }

export default function App() {
  const [user, setUser] = useState(null);
  const [cartCount, setCartCount] = useState(0);
  const [toasts, setToasts] = useState([]);
  const navigate = useNavigate();

  const addToast = useCallback((message, type = 'info') => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 3000);
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const data = await apiGet('/auth/me');
      setUser(data.user);
    } catch {
      setUser(null);
    }
  }, []);

  const loadCartCount = useCallback(async () => {
    try {
      const data = await apiGet('/api/cart');
      setCartCount(data.count);
    } catch {
      setCartCount(0);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  useEffect(() => {
    if (user) loadCartCount();
  }, [user, loadCartCount]);

  const logout = async () => {
    await apiPost('/auth/logout', {});
    setUser(null);
    setCartCount(0);
    navigate('/');
  };

  return (
    <ToastContext.Provider value={addToast}>
      <AuthContext.Provider value={{ user, setUser, cartCount, loadCartCount, logout }}>
        <Navbar />
        <main className="container">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/cart" element={<Cart />} />
            <Route path="/orders" element={<Orders />} />
          </Routes>
        </main>
        <footer className="footer">
          <div className="container">
            <p>BugBoundaries Lab — ShopSphere v0.1</p>
          </div>
        </footer>
        <Toast toasts={toasts} />
      </AuthContext.Provider>
    </ToastContext.Provider>
  );
}
