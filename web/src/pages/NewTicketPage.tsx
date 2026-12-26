import type { FormEvent } from 'react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createTicket } from '../api/tickets'

export default function NewTicketPage() {
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setSaving(true)
    try {
      const ticket = await createTicket(title, description)
      navigate(`/tickets/${ticket.id}`)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <h1>Novo chamado</h1>
      <form onSubmit={handleSubmit}>
        <label>
          Título
          <input maxLength={120} onChange={(e) => setTitle(e.target.value)} required value={title} />
        </label>
        <label>
          Descrição
          <textarea onChange={(e) => setDescription(e.target.value)} required rows={6} value={description} />
        </label>
        {error ? <p className="error">{error}</p> : null}
        <button disabled={saving} type="submit">
          Abrir chamado
        </button>
      </form>
    </div>
  )
}
