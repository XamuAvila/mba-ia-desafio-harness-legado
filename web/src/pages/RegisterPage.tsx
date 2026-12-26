import type { FormEvent } from 'react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { login, register } from '../api/auth'

export default function RegisterPage() {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    try {
      await register(name, email, password)
      await login(email, password)
      navigate('/tickets')
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div className="auth-box">
      <h1>Criar conta</h1>
      <form onSubmit={handleSubmit}>
        <label>
          Nome
          <input onChange={(e) => setName(e.target.value)} required value={name} />
        </label>
        <label>
          E-mail
          <input onChange={(e) => setEmail(e.target.value)} required type="email" value={email} />
        </label>
        <label>
          Senha (mínimo 8 caracteres)
          <input onChange={(e) => setPassword(e.target.value)} required type="password" value={password} />
        </label>
        {error ? <p className="error">{error}</p> : null}
        <button type="submit">Cadastrar</button>
      </form>
      <p>
        Já tem conta? <Link to="/login">Entrar</Link>
      </p>
    </div>
  )
}
