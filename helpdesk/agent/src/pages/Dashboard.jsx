import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { api, timeAgo } from '../api'
import { useToast } from '../App'
import AgentStats from '../components/AgentStats'

export default function Dashboard() {
  const toast = useToast()
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const load = async () => {
      try {
        const data = await api('/dashboard')
        setStats(data)
      } catch (err) {
        toast(err.message, 'error')
      }
      setLoading(false)
    }
    load()
  }, [])

  if (loading) return <div className="empty-state">Loading...</div>

  return (
    <>
      <h2>Dashboard</h2>
      <AgentStats stats={stats} />
      <div className="panel-row">
        <div className="panel">
          <h3>Recent Tickets</h3>
          <div className="list-container">
            {!stats?.recent_tickets?.length ? (
              <div className="empty-state">No tickets yet.</div>
            ) : (
              stats.recent_tickets.map(rt => (
                <Link to={`/tickets/${rt.id}`} key={rt.id} className="ticket-item" style={{ textDecoration: 'none', color: 'inherit' }}>
                  <div className="ticket-item-top">
                    <div className="ticket-item-subject">{rt.subject}</div>
                    <span className={`badge badge-status-${rt.status}`}>{rt.status}</span>
                  </div>
                  <div className="ticket-item-meta">
                    <span>{rt.customer_name || 'Unknown'}</span>
                    <span>{timeAgo(rt.created_at)}</span>
                    <span>{rt.priority}</span>
                  </div>
                </Link>
              ))
            )}
          </div>
        </div>
        <div className="panel">
          <h3>Agent Assignment</h3>
          <div className="list-container">
            {!stats?.agent_assignments?.length ? (
              <div className="empty-state">No assignments yet.</div>
            ) : (
              stats.agent_assignments.map(a => {
                const pct = stats.totals?.total ? Math.round((a.count / stats.totals.total) * 100) : 0
                return (
                  <div key={a.agent_id || 'unassigned'}>
                    <div className="agent-assign-row">
                      <span>{a.username || 'Unassigned'}</span>
                      <strong>{a.count}</strong>
                    </div>
                    <div className="agent-assign-bar"><span style={{ width: `${pct}%` }}></span></div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      </div>
    </>
  )
}
