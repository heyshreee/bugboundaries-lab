import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../App'

export default function MyCourses() {
  const { user } = useAuth()
  const [courses, setCourses] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!user) return
    api('/api/courses')
      .then(async (data) => {
        const allCourses = data.courses || []
        const enrolled = []
        for (const c of allCourses) {
          try {
            const { enrollments } = await api(`/api/courses/${c.id}/enrollments`)
            if (enrollments.some(e => e.student_id === user.id && e.status === 'active')) {
              enrolled.push(c)
            }
          } catch { /* skip */ }
        }
        setCourses(enrolled)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [user])

  if (loading) return <div className="empty-state">Loading...</div>

  return (
    <>
      <h2 style={{ marginBottom: '1rem' }}>My Courses</h2>
      {courses.length ? (
        <div className="grid">
          {courses.map(c => (
            <Link to={`/courses/${c.id}`} key={c.id} className="card card-link">
              <h3>{c.title}</h3>
              <p style={{ color: '#94a3b8', marginTop: '0.3rem', fontSize: '0.9rem' }}>
                {(c.description || '').slice(0, 80)}
              </p>
            </Link>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <p>You haven't enrolled in any courses yet.</p>
          <Link to="/courses" className="btn btn-primary" style={{ marginTop: '1rem' }}>Browse Courses</Link>
        </div>
      )}
    </>
  )
}
