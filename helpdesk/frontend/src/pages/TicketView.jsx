import { useState, useEffect } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useToast } from '../App'
import TicketDetail from '../components/TicketDetail'
import MessageForm from '../components/MessageForm'

export default function TicketView() {
  const { id } = useParams()
  const toast = useToast()
  const navigate = useNavigate()
  const [ticket, setTicket] = useState(null)
  const [messages, setMessages] = useState([])
  const [loading, setLoading] = useState(true)

  const loadTicket = async () => {
    setLoading(true)
    try {
      const data = await api(`/api/tickets/${id}`)
      setTicket(data.ticket)
      setMessages(data.messages)
    } catch (err) {
      toast(err.message, 'error')
    }
    setLoading(false)
  }

  useEffect(() => {
    loadTicket()
  }, [id])

  if (loading) return <div className="empty-state">Loading...</div>
  if (!ticket) return <div className="empty-state">Ticket not found.</div>

  return (
    <>
      <Link to="/tickets">
        <button className="btn btn-sm">&larr; Back to tickets</button>
      </Link>
      <TicketDetail ticket={ticket} messages={messages} />
      <div className="card">
        <MessageForm ticketId={id} onSent={loadTicket} />
      </div>
    </>
  )
}
