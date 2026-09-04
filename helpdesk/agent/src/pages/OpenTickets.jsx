import { useState, useEffect } from 'react'
import { api } from '../api'
import { useToast } from '../App'
import TicketRow from '../components/TicketRow'

export default function OpenTickets() {
  const toast = useToast()
  const [tickets, setTickets] = useState([])
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState('open')
  const [priorityFilter, setPriorityFilter] = useState('')
  const [search, setSearch] = useState('')

  const loadTickets = async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (statusFilter) params.set('status', statusFilter)
      if (priorityFilter) params.set('priority', priorityFilter)
      if (search.trim()) params.set('search', search.trim())
      const qs = params.toString() ? '?' + params.toString() : ''
      const data = await api('/tickets' + qs)
      setTickets(data.tickets)
    } catch (err) {
      toast(err.message, 'error')
    }
    setLoading(false)
  }

  useEffect(() => {
    loadTickets()
  }, [])

  return (
    <>
      <h2>Open Tickets</h2>
      <div className="filters">
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option value="open">Open</option>
          <option value="in_progress">In Progress</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
        </select>
        <select value={priorityFilter} onChange={e => setPriorityFilter(e.target.value)}>
          <option value="">All priorities</option>
          <option value="low">Low</option>
          <option value="normal">Normal</option>
          <option value="high">High</option>
          <option value="urgent">Urgent</option>
        </select>
        <input
          type="text"
          className="input-sm"
          placeholder="Search subject or body..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') loadTickets() }}
        />
        <button className="btn btn-primary" onClick={loadTickets}>Filter</button>
      </div>
      <div className="list-container">
        {loading ? (
          <div className="empty-state">Loading...</div>
        ) : tickets.length === 0 ? (
          <div className="empty-state">No tickets match the current filters.</div>
        ) : (
          tickets.map(t => <TicketRow key={t.id} ticket={t} />)
        )}
      </div>
    </>
  )
}
