import React, { useState, useEffect } from 'react'
import { api } from '../api'
import CourseCard from '../components/CourseCard'

export default function CourseCatalog() {
  const [courses, setCourses] = useState([])
  const [search, setSearch] = useState('')
  const [level, setLevel] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api('/api/courses')
      .then(data => setCourses(data.courses || []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const filtered = courses.filter(c => {
    const matchSearch = !search || c.title.toLowerCase().includes(search.toLowerCase()) || (c.description || '').toLowerCase().includes(search.toLowerCase())
    const matchLevel = !level || c.level === level
    return matchSearch && matchLevel
  })

  if (loading) return <div className="empty-state">Loading courses...</div>

  return (
    <>
      <h2 style={{ marginBottom: '1rem' }}>Course Catalog</h2>
      <div className="filters">
        <input
          type="text"
          placeholder="Search courses..."
          style={{ minWidth: '250px' }}
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <select value={level} onChange={e => setLevel(e.target.value)}>
          <option value="">All Levels</option>
          <option value="beginner">Beginner</option>
          <option value="intermediate">Intermediate</option>
          <option value="advanced">Advanced</option>
        </select>
      </div>
      <div className="grid">
        {filtered.length ? (
          filtered.map(c => <CourseCard key={c.id} course={c} />)
        ) : (
          <div className="empty-state">No courses found</div>
        )}
      </div>
    </>
  )
}
