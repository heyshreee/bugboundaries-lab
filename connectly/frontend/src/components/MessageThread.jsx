import { useState, useEffect, useRef } from 'react'
import { api } from '../api'
import { timeAgo } from '../utils'

export default function MessageThread({ userId, currentUser, toast }) {
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(true)
  const bodyRef = useRef(null)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    setLoading(true)
    api(`/api/messages/${userId}`)
      .then(data => {
        if (!cancelled) {
          setMessages(data.messages)
          setLoading(false)
        }
      })
      .catch(err => { if (!cancelled) { toast(err.message, 'error'); setLoading(false) } })
    return () => { cancelled = true }
  }, [userId, toast])

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight
  }, [messages])

  const handleSend = async (e) => {
    e.preventDefault()
    const content = input.trim()
    if (!content) return
    try {
      await api('/api/messages', {
        method: 'POST',
        body: { receiver_id: userId, content },
      })
      setInput('')
      const data = await api(`/api/messages/${userId}`)
      setMessages(data.messages)
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  if (loading) return <div className="empty-state">Loading messages...</div>

  return (
    <>
      <div className="conversation-body" ref={bodyRef}>
        {messages.map(m => {
          const isSent = m.sender_id === currentUser.id
          return (
            <div key={m.id} className={`msg-bubble ${isSent ? 'msg-sent' : 'msg-received'}`}>
              {m.content}
              <div className="msg-time">{timeAgo(m.created_at)}</div>
            </div>
          )
        })}
      </div>
      <form className="conversation-input" onSubmit={handleSend}>
        <input
          type="text"
          placeholder="Type a message..."
          value={input}
          onChange={e => setInput(e.target.value)}
        />
        <button type="submit" className="btn btn-primary">Send</button>
      </form>
    </>
  )
}
