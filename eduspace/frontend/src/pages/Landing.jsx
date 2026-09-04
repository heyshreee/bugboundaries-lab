import React from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../App'

export default function Landing() {
  const { user } = useAuth()
  return (
    <>
      <div className="landing-hero">
        <h1>EduSpace</h1>
        <p>A modern learning platform built for students and educators. Explore courses, submit assignments, and track your progress.</p>
        <Link to="/courses" className="btn btn-primary" style={{ fontSize: '1.1rem', padding: '0.8rem 2rem' }}>Browse Courses</Link>
        {!user && (
          <div style={{ marginTop: '1.5rem' }}>
            <Link to="/register" className="btn btn-secondary">Create Account</Link>
          </div>
        )}
      </div>
      <div className="landing-features">
        <div className="card"><h3>Discover Courses</h3><p style={{ color: '#94a3b8', marginTop: '0.5rem' }}>Browse courses across multiple levels from experienced instructors.</p></div>
        <div className="card"><h3>Submit Work</h3><p style={{ color: '#94a3b8', marginTop: '0.5rem' }}>Submit assignments and receive feedback from your instructors.</p></div>
        <div className="card"><h3>Track Progress</h3><p style={{ color: '#94a3b8', marginTop: '0.5rem' }}>Monitor your grades and academic performance in real time.</p></div>
        <div className="card"><h3>Teach & Grade</h3><p style={{ color: '#94a3b8', marginTop: '0.5rem' }}>Create courses, manage assignments, and grade student submissions.</p></div>
      </div>
    </>
  )
}
