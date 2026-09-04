import { useState, useEffect } from 'react'
import { api } from '../api'
import { useAuth, useToast } from '../App'
import TicketRow from '../components/TicketRow'

export default function MyAssigned() {
  const { user } = useAuth()
  const toast = useToast()
  const [tickets, setTickets] = useState([])
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState('')

  const loadTickets = async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (statusFilter) params.set('status', statusFilter)
      const qs = params.toString() ? '?' + params.toString() : ''
      const data = await api('/tickets' + qs)
      // Filter to only tickets assigned to this agent
      const myTickets = data.tickets.filter(t => t.agent_id === user.id)
      setTickets(myTickets)
    } catch (err) {
      toast(err.message, 'error')
    }
    setLoading(false)
  }

  useEffect(() => {
    loadTickets()
  }, [statusFilter])

  return (
    <>
      <h2>My Assigned Tickets</h2>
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
          <div className="empty-state">No tickets assigned to you.</div>
        ) : (
          tickets.map(t => <TicketRow key={t.id} ticket={t} />)
        )}
      </div>
    </>
  )
}
