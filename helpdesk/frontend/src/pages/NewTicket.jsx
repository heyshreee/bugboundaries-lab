import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useAuth, useToast } from '../App'

export default function NewTicket() {
  const { user } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [category, setCategory] = useState('')
  const [priority, setPriority] = useState('normal')
  const [loading, setLoading] = useState(false)

  if (!user) {
    navigate('/login')
    return null
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const trimmedSubject = subject.trim()
    const trimmedBody = body.trim()
    if (!trimmedSubject || !trimmedBody) {
      toast('Subject and description are required', 'error')
      return
    }
    setLoading(true)
    try {
      const data = await api('/api/tickets', {
        method: 'POST',
        body: {
          subject: trimmedSubject,
          body: trimmedBody,
          category: category || undefined,
          priority,
        },
      })
      toast('Ticket created', 'success')
      navigate(`/tickets/${data.ticket.id}`)
    } catch (err) {
      toast(err.message, 'error')
    }
    setLoading(false)
  }

  return (
    <>
      <h2>Create a Ticket</h2>
      <form className="card form-card" onSubmit={handleSubmit}>
        <label htmlFor="ticketSubject">Subject</label>
        <input
          type="text"
          id="ticketSubject"
          className="input-block"
          value={subject}
          onChange={e => setSubject(e.target.value)}
          required
        />
        <label htmlFor="ticketCategory">Category</label>
        <select
          id="ticketCategory"
          className="input-block"
          value={category}
          onChange={e => setCategory(e.target.value)}
        >
          <option value="">General</option>
          <option value="billing">Billing</option>
          <option value="technical">Technical</option>
          <option value="product">Product</option>
          <option value="account">Account</option>
          <option value="other">Other</option>
        </select>
        <label htmlFor="ticketPriority">Priority</label>
        <select
          id="ticketPriority"
          className="input-block"
          value={priority}
          onChange={e => setPriority(e.target.value)}
        >
          <option value="normal">Normal</option>
          <option value="high">High</option>
          <option value="urgent">Urgent</option>
          <option value="low">Low</option>
        </select>
        <label htmlFor="ticketBody">Description</label>
        <textarea
          id="ticketBody"
          className="input-block"
          rows="6"
          placeholder="Describe your issue in detail..."
          value={body}
          onChange={e => setBody(e.target.value)}
          required
        />
        <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
          {loading ? 'Submitting...' : 'Submit Ticket'}
        </button>
      </form>
    </>
  )
}
