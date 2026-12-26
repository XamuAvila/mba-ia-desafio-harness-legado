import type { FormEvent } from 'react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { login } from '../api/auth'

export default function LoginPage() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    try {
      await login(email, password)
      navigate('/tickets')
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div className="auth-box">
      <h1>Entrar no Balcão</h1>
      <form onSubmit={handleSubmit}>
        <label>
          E-mail
          <input onChange={(e) => setEmail(e.target.value)} required type="email" value={email} />
        </label>
        <label>
          Senha
          <input onChange={(e) => setPassword(e.target.value)} required type="password" value={password} />
        </label>
        {error ? <p className="error">{error}</p> : null}
        <button type="submit">Entrar</button>
      </form>
      <p>
        Não tem conta? <Link to="/register">Cadastre-se</Link>
      </p>
    </div>
  )
}
