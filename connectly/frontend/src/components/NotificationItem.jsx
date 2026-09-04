import { timeAgo } from '../utils'

const icons = { comment: '\u{1F4AC}', follow: '\u{1F464}', message: '\u{2709}' }

export default function NotificationItem({ notification: n }) {
  return (
    <div className={`notif-item ${n.is_read ? '' : 'unread'}`}>
      <div className="notif-icon">{icons[n.type] || '\u{1F514}'}</div>
      <div className="notif-text">{n.content}</div>
      <div className="notif-time">{timeAgo(n.created_at)}</div>
    </div>
  )
}
