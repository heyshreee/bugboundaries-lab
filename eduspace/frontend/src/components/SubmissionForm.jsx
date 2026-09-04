import React, { useState } from 'react'
import { api } from '../api'
import { useToast } from '../App'

export default function SubmissionForm({ assignmentId, onSuccess }) {
  const [content, setContent] = useState('')
  const [fileUrl, setFileUrl] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const { addToast } = useToast()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSubmitting(true)
    try {
      await api(`/api/assignments/${assignmentId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ content, file_url: fileUrl || null }),
      })
      addToast('Submitted!', 'success')
      if (onSuccess) onSuccess()
    } catch (err) {
      addToast(err.message, 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card" style={{ maxWidth: '600px' }}>
      <div className="form-group">
        <label>Your Answer</label>
        <textarea
          value={content}
          onChange={e => setContent(e.target.value)}
          required
          placeholder="Write your submission here..."
        />
      </div>
      <div className="form-group">
        <label>File URL (optional)</label>
        <input
          type="url"
          value={fileUrl}
          onChange={e => setFileUrl(e.target.value)}
          placeholder="https://..."
        />
      </div>
      <button className="btn btn-primary" type="submit" disabled={submitting}>
        {submitting ? 'Submitting...' : 'Submit'}
      </button>
    </form>
  )
}
