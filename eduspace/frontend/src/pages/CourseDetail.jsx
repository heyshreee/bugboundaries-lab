import React, { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useAuth, useToast } from '../App'
import AssignmentCard from '../components/AssignmentCard'

export default function CourseDetail() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const { addToast } = useToast()
  const [course, setCourse] = useState(null)
  const [enrollmentCount, setEnrollmentCount] = useState(0)
  const [assignments, setAssignments] = useState([])
  const [isEnrolled, setIsEnrolled] = useState(false)
  const [loading, setLoading] = useState(true)
  const [showCreateForm, setShowCreateForm] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const { course: c, enrollment_count } = await api(`/api/courses/${id}`)
      setCourse(c)
      setEnrollmentCount(enrollment_count)

      if (user) {
        try {
          const data = await api(`/api/courses/${id}/assignments`)
          setAssignments(data.assignments || [])
        } catch { setAssignments([]) }

        if (user.role === 'student') {
          try {
            const data = await api(`/api/courses/${id}/enrollments`)
            setIsEnrolled(data.enrollments.some(e => e.student_id === user.id && e.status === 'active'))
          } catch { setIsEnrolled(false) }
        }
      }
    } catch (err) {
      addToast(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [id, user, addToast])

  useEffect(() => { loadData() }, [loadData])

  const handleEnroll = async () => {
    try {
      await api(`/api/courses/${id}/enroll`, { method: 'POST' })
      addToast('Enrolled!', 'success')
      loadData()
    } catch (err) {
      addToast(err.message, 'error')
    }
  }

  const handleCreateAssignment = async (e) => {
    e.preventDefault()
    const form = e.target
    try {
      await api(`/api/courses/${id}/assignments`, {
        method: 'POST',
        body: JSON.stringify({
          title: form.title.value,
          description: form.description.value,
          due_date: form.due_date.value || null,
          max_score: parseInt(form.max_score.value) || 100,
        }),
      })
      addToast('Assignment created!', 'success')
      setShowCreateForm(false)
      loadData()
    } catch (err) {
      addToast(err.message, 'error')
    }
  }

  const handleViewSubmissions = async (assignment) => {
    navigate(`/assignments/${assignment.id}`)
  }

  if (loading) return <div className="empty-state">Loading...</div>
  if (!course) return <div className="error">Course not found</div>

  const levelClass = course.level === 'advanced' ? 'red' : course.level === 'intermediate' ? 'yellow' : 'blue'

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', marginBottom: '1.5rem' }}>
        <div>
          <h2>{course.title}</h2>
          <span className={`badge badge-${levelClass}`}>{course.level}</span>
          <span style={{ color: '#64748b', marginLeft: '1rem' }}>{enrollmentCount}/{course.max_students} enrolled</span>
        </div>
        {user?.role === 'student' && !isEnrolled && (
          <button className="btn btn-primary" onClick={handleEnroll}>Enroll</button>
        )}
        {isEnrolled && <span className="badge badge-green">Enrolled</span>}
      </div>
      <div className="card"><p style={{ color: '#94a3b8' }}>{course.description || 'No description'}</p></div>
      <h3 style={{ margin: '1.5rem 0 1rem' }}>Assignments</h3>
      {(user?.role === 'teacher' || user?.role === 'admin') && (
        <button className="btn btn-secondary" onClick={() => setShowCreateForm(!showCreateForm)} style={{ marginBottom: '1rem' }}>
          {showCreateForm ? 'Cancel' : '+ New Assignment'}
        </button>
      )}
      {showCreateForm && (
        <form onSubmit={handleCreateAssignment} className="card" style={{ marginBottom: '1rem' }}>
          <h3>New Assignment</h3>
          <div className="form-group"><label>Title</label><input name="title" required /></div>
          <div className="form-group"><label>Description</label><textarea name="description" /></div>
          <div className="form-group"><label>Due Date</label><input type="datetime-local" name="due_date" /></div>
          <div className="form-group"><label>Max Score</label><input type="number" name="max_score" defaultValue={100} /></div>
          <button className="btn btn-primary" type="submit">Create</button>
        </form>
      )}
      {assignments.length ? (
        assignments.map(a => (
          <AssignmentCard
            key={a.id}
            assignment={a}
            onAction={handleViewSubmissions}
            actionLabel={
              user?.role === 'student' && isEnrolled ? 'Submit' :
              (user?.role === 'teacher' || user?.role === 'admin') ? 'View Submissions' :
              undefined
            }
          />
        ))
      ) : (
        <div className="empty-state">No assignments yet</div>
      )}
    </>
  )
}
