import { useState } from 'react'

export default function AuthModal({ type, onSubmit, onClose, switchTo }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [email, setEmail] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      if (type === 'login') {
        await onSubmit(username, password)
      } else {
        await onSubmit(username, email, password, displayName)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal">
      <div className="modal-overlay" onClick={onClose}></div>
      <div className="modal-content card">
        <h2>{type === 'login' ? 'Log In' : 'Sign Up'}</h2>
        {error && <div className="empty-state" style={{ color: 'var(--danger)', padding: '0.5rem' }}>{error}</div>}
        <form onSubmit={handleSubmit}>
          <input
            type="text"
            placeholder="Username"
            className="input-block"
            value={username}
            onChange={e => setUsername(e.target.value)}
            required
          />
          {type === 'register' && (
            <>
              <input
                type="email"
                placeholder="Email"
                className="input-block"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
              />
            </>
          )}
          <input
            type="password"
            placeholder="Password"
            className="input-block"
            value={password}
            onChange={e => setPassword(e.target.value)}
            required
          />
          {type === 'register' && (
            <input
              type="text"
              placeholder="Display Name"
              className="input-block"
              value={displayName}
              onChange={e => setDisplayName(e.target.value)}
            />
          )}
          <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
            {loading ? 'Loading...' : type === 'login' ? 'Log In' : 'Create Account'}
          </button>
        </form>
        <p className="modal-alt">
          {type === 'login' ? (
            <>Don't have an account? <a href="#" onClick={e => { e.preventDefault(); switchTo() }}>Sign up</a></>
          ) : (
            <>Already have an account? <a href="#" onClick={e => { e.preventDefault(); switchTo() }}>Log in</a></>
          )}
        </p>
        <button className="modal-close" onClick={onClose}>&times;</button>
      </div>
    </div>
  )
}
