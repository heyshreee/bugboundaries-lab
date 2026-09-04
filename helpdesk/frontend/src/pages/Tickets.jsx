import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useAuth, useToast } from '../App'
import TicketCard from '../components/TicketCard'

export default function Tickets() {
  const { user } = useAuth()
  const toast = useToast()
  const [tickets, setTickets] = useState([])
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState('')

  useEffect(() => {
    loadTickets()
  }, [statusFilter])

  const loadTickets = async () => {
    setLoading(true)
    if (!user) {
      setTickets([])
      setLoading(false)
      return
    }
    try {
      let url = '/api/tickets'
      if (statusFilter) url += `?status=${encodeURIComponent(statusFilter)}`
      const data = await api(url)
      setTickets(data.tickets)
    } catch (err) {
      toast(err.message, 'error')
    }
    setLoading(false)
  }

  if (!user) {
    return (
      <div className="empty-state">
        <p>Log in to view your tickets.</p>
        <Link to="/login"><button className="btn btn-primary" style={{ marginTop: '1rem' }}>Log In</button></Link>
      </div>
    )
  }

  return (
    <>
      <div className="view-header">
        <h2>My Tickets</h2>
        <Link to="/tickets/new"><button className="btn btn-primary">New Ticket</button></Link>
      </div>
      <div className="filters">
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option value="open">Open</option>
          <option value="in_progress">In Progress</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
        </select>
      </div>
      <div className="list-container">
        {loading ? (
          <div className="empty-state">Loading...</div>
        ) : tickets.length === 0 ? (
          <div className="empty-state">No tickets yet. Create one to get support.</div>
        ) : (
          tickets.map(t => <TicketCard key={t.id} ticket={t} />)
        )}
      </div>
    </>
  )
}
