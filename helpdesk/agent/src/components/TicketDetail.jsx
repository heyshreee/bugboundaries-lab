import { timeAgo, formatDate } from '../api'

export default function TicketDetail({ ticket, messages, attachments }) {
  return (
    <>
      <div className="ticket-detail-card card">
        <div className="ticket-detail-header">
          <h3>{ticket.subject}</h3>
          <div>
            <span className={`badge badge-status-${ticket.status}`}>{ticket.status}</span>
            <span className={`badge badge-priority-${ticket.priority}`}>{ticket.priority}</span>
          </div>
        </div>
        <div className="ticket-detail-meta">
          <span>ID: {ticket.id}</span>
          <span>Customer: {ticket.customer_display_name || ticket.customer_name || 'Unknown'}</span>
          {ticket.agent_name ? <span>Agent: {ticket.agent_name}</span> : <span>Unassigned</span>}
          <span>Category: {ticket.category || 'General'}</span>
          <span>Created: {formatDate(ticket.created_at)}</span>
          <span>Updated: {timeAgo(ticket.updated_at)}</span>
        </div>
        {attachments && attachments.length > 0 && (
          <div className="ticket-detail-meta">
            <span>Attachments: {attachments.map(a => a.filename).join(', ')}</span>
          </div>
        )}
        <div className="message-body">{ticket.body}</div>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: '0.75rem' }}>Conversation</h3>
        <div className="thread">
          {messages.length === 0 && <div className="empty-state">No messages yet.</div>}
          {messages.map(m => (
            <div className="message" key={m.id}>
              <div className="message-avatar">{(m.username || '?')[0].toUpperCase()}</div>
              <div className={`message-content ${m.is_internal ? 'internal' : ''}`}>
                <div className="message-header">
                  <span className="message-author">
                    {m.username}
                    {m.message_type === 'internal_note' && (
                      <span className="message-type-label">Internal</span>
                    )}
                  </span>
                  <span className="message-time">{timeAgo(m.created_at)}</span>
                </div>
                <div className="message-body">{m.body}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
