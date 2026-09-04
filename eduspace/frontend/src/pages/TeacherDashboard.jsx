import React, { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useAuth, useToast } from '../App'

export default function TeacherDashboard() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { addToast } = useToast()
  const [courses, setCourses] = useState([])
  const [loading, setLoading] = useState(true)
  const [showCreateForm, setShowCreateForm] = useState(false)

  useEffect(() => {
    if (!user) return
    api('/api/courses')
      .then(data => {
        const myCourses = (data.courses || []).filter(c => c.instructor_id === user.id)
        setCourses(myCourses)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [user])

  const handleCreateCourse = async (e) => {
    e.preventDefault()
    const form = e.target
    try {
      await api('/api/courses', {
        method: 'POST',
        body: JSON.stringify({
          title: form.title.value,
          description: form.description.value,
          level: form.level.value,
          max_students: parseInt(form.max_students.value) || 30,
        }),
      })
      addToast('Course created!', 'success')
      setShowCreateForm(false)
      // reload
      const data = await api('/api/courses')
      setCourses((data.courses || []).filter(c => c.instructor_id === user.id))
    } catch (err) {
      addToast(err.message, 'error')
    }
  }

  if (loading) return <div className="empty-state">Loading...</div>

  return (
    <>
      <h2 style={{ marginBottom: '1rem' }}>Teacher Dashboard</h2>
      <button className="btn btn-primary" onClick={() => setShowCreateForm(!showCreateForm)} style={{ marginBottom: '1.5rem' }}>
        {showCreateForm ? 'Cancel' : '+ New Course'}
      </button>
      {showCreateForm && (
        <form onSubmit={handleCreateCourse} className="card" style={{ marginBottom: '1.5rem' }}>
          <h3>Create Course</h3>
          <div className="form-group"><label>Title</label><input name="title" required /></div>
          <div className="form-group"><label>Description</label><textarea name="description" /></div>
          <div className="form-group">
            <label>Level</label>
            <select name="level">
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
          </div>
          <div className="form-group"><label>Max Students</label><input type="number" name="max_students" defaultValue={30} /></div>
          <button className="btn btn-primary" type="submit">Create</button>
        </form>
      )}
      <div className="grid">
        {courses.length ? courses.map(c => (
          <Link to={`/courses/${c.id}`} key={c.id} className="card card-link">
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <h3>{c.title}</h3>
              <span className={`badge badge-${c.is_published ? 'green' : 'yellow'}`}>
                {c.is_published ? 'Published' : 'Draft'}
              </span>
            </div>
            <p style={{ color: '#94a3b8', marginTop: '0.3rem', fontSize: '0.9rem' }}>
              {(c.description || '').slice(0, 80)}
            </p>
          </Link>
        )) : (
          <div className="empty-state">No courses yet. Create one!</div>
        )}
      </div>
    </>
  )
}
