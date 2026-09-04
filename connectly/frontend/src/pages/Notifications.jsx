import { useState, useEffect } from 'react'
import { api } from '../api'
import NotificationItem from '../components/NotificationItem'

export default function Notifications({ user, toast }) {
  const [notifications, setNotifications] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    api('/api/notifications')
      .then(data => { if (!cancelled) setNotifications(data.notifications) })
      .catch(err => { if (!cancelled) setError(err.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  if (loading) return <div className="empty-state">Loading...</div>
  if (error) return <div className="empty-state">{error}</div>

  return (
    <>
      <h2>Notifications</h2>
      {notifications.length === 0 ? (
        <div className="empty-state">No notifications yet.</div>
      ) : (
        notifications.map(n => <NotificationItem key={n.id} notification={n} />)
      )}
    </>
  )
}
