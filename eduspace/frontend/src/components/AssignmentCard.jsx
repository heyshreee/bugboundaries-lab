import React from 'react'

export default function AssignmentCard({ assignment, onAction, actionLabel }) {
  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
        <div>
          <h3>{assignment.title}</h3>
          <p style={{ color: '#94a3b8', marginTop: '0.3rem' }}>{assignment.description || ''}</p>
          <p style={{ color: '#64748b', marginTop: '0.5rem', fontSize: '0.85rem' }}>
            Due: {assignment.due_date ? new Date(assignment.due_date).toLocaleDateString() : 'No deadline'}
            {' | '}Max: {assignment.max_score} pts
          </p>
        </div>
        {actionLabel && (
          <button className="btn btn-primary" onClick={() => onAction(assignment)} style={{ fontSize: '0.8rem' }}>
            {actionLabel}
          </button>
        )}
      </div>
    </div>
  )
}
