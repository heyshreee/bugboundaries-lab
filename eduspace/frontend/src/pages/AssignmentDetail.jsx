import React, { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useAuth, useToast } from '../App'
import SubmissionForm from '../components/SubmissionForm'
import GradeBadge from '../components/GradeBadge'

export default function AssignmentDetail() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const { addToast } = useToast()
  const [assignment, setAssignment] = useState(null)
  const [submissions, setSubmissions] = useState([])
  const [loading, setLoading] = useState(true)
  const [showGradeForm, setShowGradeForm] = useState(null)

  useEffect(() => {
    api(`/api/assignments/${id}`)
      .then(data => setAssignment(data.assignment))
      .catch(err => addToast(err.message, 'error'))
      .finally(() => setLoading(false))
  }, [id, addToast])

  const loadSubmissions = async () => {
    if (!assignment) return
    try {
      const data = await api(`/api/assignments/${id}/submissions`)
      setSubmissions(data.submissions || [])
    } catch { /* teacher/admin only */ }
  }

  useEffect(() => {
    if (user?.role === 'teacher' || user?.role === 'admin') loadSubmissions()
  }, [assignment, user])

  const handleGrade = async (e) => {
    e.preventDefault()
    const form = e.target
    try {
      await api(`/api/submissions/${showGradeForm}/grade`, {
        method: 'POST',
        body: JSON.stringify({
          grade: parseInt(form.score.value),
          feedback: form.feedback.value,
        }),
      })
      addToast('Grade submitted!', 'success')
      setShowGradeForm(null)
      loadSubmissions()
    } catch (err) {
      addToast(err.message, 'error')
    }
  }

  if (loading) return <div className="empty-state">Loading...</div>
  if (!assignment) return <div className="error">Assignment not found</div>

  return (
    <div style={{ maxWidth: '800px', margin: '2rem auto' }}>
      <button className="btn btn-secondary" onClick={() => navigate(-1)} style={{ marginBottom: '1rem' }}>Back</button>
      <h2>{assignment.title}</h2>
      <p style={{ color: '#94a3b8', margin: '0.5rem 0' }}>{assignment.description || ''}</p>
      <p style={{ color: '#64748b', fontSize: '0.85rem' }}>
        Due: {assignment.due_date ? new Date(assignment.due_date).toLocaleDateString() : 'No deadline'}
        {' | '}Max: {assignment.max_score} pts
      </p>

      {user?.role === 'student' && (
        <div style={{ marginTop: '2rem' }}>
          <h3>Submit Your Work</h3>
          <SubmissionForm assignmentId={id} onSuccess={() => addToast('Submitted!', 'success')} />
        </div>
      )}

      {(user?.role === 'teacher' || user?.role === 'admin') && (
        <div style={{ marginTop: '2rem' }}>
          <h3>Submissions</h3>
          {submissions.length ? (
            <table>
              <thead>
                <tr><th>Student</th><th>Submitted</th><th>Grade</th><th>Action</th></tr>
              </thead>
              <tbody>
                {submissions.map(s => (
                  <tr key={s.id}>
                    <td>{s.student_id}</td>
                    <td>{new Date(s.submitted_at).toLocaleDateString()}</td>
                    <td><GradeBadge score={s.grade} /></td>
                    <td>
                      {s.grade == null && (
                        <button className="btn btn-primary" onClick={() => setShowGradeForm(s.id)} style={{ fontSize: '0.75rem' }}>Grade</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p style={{ color: '#64748b', marginTop: '1rem' }}>No submissions</p>
          )}
          {showGradeForm && (
            <form onSubmit={handleGrade} className="card" style={{ marginTop: '1rem' }}>
              <div className="form-group"><label>Score</label><input name="score" type="number" min="0" max={assignment.max_score} required /></div>
              <div className="form-group"><label>Feedback</label><textarea name="feedback" /></div>
              <button className="btn btn-primary" type="submit">Submit Grade</button>
              <button className="btn btn-secondary" type="button" onClick={() => setShowGradeForm(null)} style={{ marginLeft: '0.5rem' }}>Cancel</button>
            </form>
          )}
        </div>
      )}
    </div>
  )
}
