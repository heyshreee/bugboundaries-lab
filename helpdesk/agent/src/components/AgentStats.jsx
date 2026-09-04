export default function AgentStats({ stats }) {
  if (!stats) return <div className="empty-state">Loading...</div>

  const items = [
    { label: 'Total Tickets', value: stats.totals?.total ?? 0 },
    { label: 'Open', value: stats.by_status?.open ?? 0 },
    { label: 'In Progress', value: stats.by_status?.in_progress ?? 0 },
    { label: 'Resolved', value: stats.by_status?.resolved ?? 0 },
    { label: 'Unassigned', value: stats.totals?.unassigned ?? 0 },
  ]

  return (
    <div className="stat-grid">
      {items.map(s => (
        <div className="stat-card" key={s.label}>
          <div className="stat-value">{s.value}</div>
          <div className="stat-label">{s.label}</div>
        </div>
      ))}
    </div>
  )
}
