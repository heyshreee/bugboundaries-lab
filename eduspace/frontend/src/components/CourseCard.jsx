import React from 'react'
import { Link } from 'react-router-dom'

export default function CourseCard({ course }) {
  const levelClass = course.level === 'advanced' ? 'red' : course.level === 'intermediate' ? 'yellow' : 'blue'
  return (
    <Link to={`/courses/${course.id}`} className="card card-link">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
        <h3>{course.title}</h3>
        <span className={`badge badge-${levelClass}`}>{course.level}</span>
      </div>
      <p style={{ color: '#94a3b8', marginTop: '0.5rem', fontSize: '0.9rem' }}>
        {(course.description || 'No description').slice(0, 120)}
      </p>
      <p style={{ color: '#64748b', marginTop: '0.8rem', fontSize: '0.8rem' }}>
        Max {course.max_students} students
      </p>
    </Link>
  )
}
