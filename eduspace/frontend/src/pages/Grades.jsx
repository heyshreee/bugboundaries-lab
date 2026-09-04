import React, { useState, useEffect } from 'react'
import { api } from '../api'
import { useToast } from '../App'

export default function Grades() {
  const [grades, setGrades] = useState([])
  const [loading, setLoading] = useState(true)
  const { addToast } = useToast()

  useEffect(() => {
    api('/api/grades')
      .then(data => setGrades(data.grades || []))
      .catch(err => addToast(err.message, 'error'))
      .finally(() => setLoading(false))
  }, [addToast])

  if (loading) return <div className="empty-state">Loading...</div>

  if (!grades.length) {
    return (
      <div className="empty-state">
        <h2>My Grades</h2>
        <p>No grades yet</p>
      </div>
    )
  }

  const avg = Math.round(grades.reduce((s, g) => s + g.score, 0) / grades.length)

  return (
    <>
      <h2 style={{ marginBottom: '1rem' }}>My Grades</h2>
      <div className="stats">
        <div className="stat-card">
          <div className="stat-value">{avg}%</div>
          <div className="stat-label">Average</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{grades.length}</div>
          <div className="stat-label">Graded</div>
        </div>
      </div>
      <table>
        <thead>
          <tr><th>Course</th><th>Assignment</th><th>Score</th><th>Date</th></tr>
        </thead>
        <tbody>
          {grades.map(g => (
            <tr key={g.id}>
              <td>{g.course_title}</td>
              <td>{g.assignment_title}</td>
              <td>{g.score}/100</td>
              <td>{new Date(g.graded_at).toLocaleDateString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
