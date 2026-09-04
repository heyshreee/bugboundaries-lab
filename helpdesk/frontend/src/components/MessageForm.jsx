import { useState } from 'react'
import { api } from '../api'
import { useToast } from '../App'

export default function MessageForm({ ticketId, onSent }) {
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const toast = useToast()

  const handleSubmit = async (e) => {
    e.preventDefault()
    const trimmed = body.trim()
    if (!trimmed) return
    setSending(true)
    try {
      await api(`/api/tickets/${ticketId}/messages`, {
        method: 'POST',
        body: { body: trimmed },
      })
      setBody('')
      onSent()
    } catch (err) {
      toast(err.message, 'error')
    }
    setSending(false)
  }

  return (
    <form className="message-form" onSubmit={handleSubmit}>
      <textarea
        className="input-block"
        rows="3"
        placeholder="Write a reply..."
        value={body}
        onChange={e => setBody(e.target.value)}
      />
      <button type="submit" className="btn btn-primary" disabled={sending}>
        {sending ? 'Sending...' : 'Send Reply'}
      </button>
    </form>
  )
}
