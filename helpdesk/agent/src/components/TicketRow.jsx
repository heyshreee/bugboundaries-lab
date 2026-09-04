import { Link } from 'react-router-dom'
import { timeAgo } from '../api'

export default function TicketRow({ ticket }) {
  return (
    <Link to={`/tickets/${ticket.id}`} className="ticket-item" style={{ textDecoration: 'none', color: 'inherit' }}>
      <div className="ticket-item-top">
        <div className="ticket-item-subject">{ticket.subject}</div>
        <div>
          <span className={`badge badge-status-${ticket.status}`}>{ticket.status}</span>
          <span className={`badge badge-priority-${ticket.priority}`}>{ticket.priority}</span>
        </div>
      </div>
      <div className="ticket-item-meta">
        <span>#{ticket.id.slice(0, 8)}</span>
        <span>Customer: {ticket.customer_name || 'Unknown'}</span>
        {ticket.agent_name ? (
          <span>Agent: {ticket.agent_name}</span>
        ) : (
          <span style={{ color: 'var(--danger)' }}>Unassigned</span>
        )}
        <span>{ticket.category || 'General'}</span>
        <span>{timeAgo(ticket.created_at)}</span>
        <span>{ticket.message_count || 0} messages</span>
      </div>
    </Link>
  )
}
