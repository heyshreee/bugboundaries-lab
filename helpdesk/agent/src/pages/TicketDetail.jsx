import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { api } from '../api'
import { useToast } from '../App'
import TicketDetail from '../components/TicketDetail'

export default function TicketDetailPage() {
  const { id } = useParams()
  const toast = useToast()
  const [ticket, setTicket] = useState(null)
  const [messages, setMessages] = useState([])
  const [attachments, setAttachments] = useState([])
  const [agents, setAgents] = useState([])
  const [loading, setLoading] = useState(true)
  const [editStatus, setEditStatus] = useState('')
  const [editPriority, setEditPriority] = useState('')
  const [editAgent, setEditAgent] = useState('')
  const [editCategory, setEditCategory] = useState('')
  const [replyBody, setReplyBody] = useState('')
  const [internalBody, setInternalBody] = useState('')

  const loadTicket = async () => {
    setLoading(true)
    try {
      const [ticketData, agentsData] = await Promise.all([
        api(`/tickets/${id}`),
        api('/agents'),
      ])
      setTicket(ticketData.ticket)
      setMessages(ticketData.messages)
      setAttachments(ticketData.attachments || [])
      setAgents(agentsData.agents || [])
      setEditStatus(ticketData.ticket.status)
      setEditPriority(ticketData.ticket.priority)
      setEditAgent(ticketData.ticket.agent_id || '')
      setEditCategory(ticketData.ticket.category || '')
    } catch (err) {
      toast(err.message, 'error')
    }
    setLoading(false)
  }

  useEffect(() => {
    loadTicket()
  }, [id])

  const handleUpdate = async () => {
    try {
      await api(`/tickets/${id}`, {
        method: 'PUT',
        body: {
          status: editStatus,
          priority: editPriority,
          assigned_to: editAgent || null,
          category: editCategory || null,
        },
      })
      toast('Ticket updated', 'success')
      loadTicket()
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  const handleReply = async (e) => {
    e.preventDefault()
    const trimmed = replyBody.trim()
    if (!trimmed) return
    try {
      await api(`/tickets/${id}/messages`, {
        method: 'POST',
        body: { body: trimmed, message_type: 'agent_reply', is_internal: false },
      })
      setReplyBody('')
      loadTicket()
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  const handleInternal = async (e) => {
    e.preventDefault()
    const trimmed = internalBody.trim()
    if (!trimmed) return
    try {
      await api(`/tickets/${id}/messages`, {
        method: 'POST',
        body: { body: trimmed, message_type: 'internal_note', is_internal: true },
      })
      setInternalBody('')
      loadTicket()
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  if (loading) return <div className="empty-state">Loading...</div>
  if (!ticket) return <div className="empty-state">Ticket not found.</div>

  return (
    <>
      <Link to="/open">
        <button className="btn btn-sm">&larr; Back to queue</button>
      </Link>

      <TicketDetail ticket={ticket} messages={messages} attachments={attachments} />

      <div className="card ticket-actions">
        <div className="ticket-actions-title">Agent Controls</div>
        <div className="ticket-actions-row">
          <label>
            Status
            <select className="input-block" value={editStatus} onChange={e => setEditStatus(e.target.value)}>
              <option value="open">Open</option>
              <option value="in_progress">In Progress</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
            </select>
          </label>
          <label>
            Priority
            <select className="input-block" value={editPriority} onChange={e => setEditPriority(e.target.value)}>
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </label>
          <label>
            Assigned To
            <select className="input-block" value={editAgent} onChange={e => setEditAgent(e.target.value)}>
              <option value="">Unassigned</option>
              {agents.map(a => (
                <option key={a.id} value={a.id}>{a.username}</option>
              ))}
            </select>
          </label>
          <label>
            Category
            <input
              type="text"
              className="input-block"
              value={editCategory}
              onChange={e => setEditCategory(e.target.value)}
              placeholder="General"
            />
          </label>
          <button className="btn btn-primary" onClick={handleUpdate}>Save Changes</button>
        </div>
      </div>

      <div className="card">
        <form className="message-form" onSubmit={handleReply}>
          <textarea
            className="input-block"
            rows="3"
            placeholder="Send a reply to the customer..."
            value={replyBody}
            onChange={e => setReplyBody(e.target.value)}
          />
          <button type="submit" className="btn btn-primary">Send Reply</button>
        </form>

        <form className="message-form" onSubmit={handleInternal}>
          <textarea
            className="input-block"
            rows="2"
            placeholder="Add an internal note (not visible to customer)..."
            value={internalBody}
            onChange={e => setInternalBody(e.target.value)}
          />
          <button type="submit" className="btn">Add Internal Note</button>
        </form>
      </div>
    </>
  )
}
