import React from 'react'

export default function GradeBadge({ score, maxScore = 100 }) {
  if (score == null) return <span style={{ color: '#fbbf24' }}>Pending</span>
  const pct = Math.round((score / maxScore) * 100)
  let color = '#ef4444'
  if (pct >= 90) color = '#10b981'
  else if (pct >= 70) color = '#3b82f6'
  else if (pct >= 50) color = '#fbbf24'
  return <span style={{ color, fontWeight: 600 }}>{score}/{maxScore}</span>
}
