import { describe, expect, it } from 'vitest'
import type { User } from '../domain/ticket'
import type { NewUser, UserRepository } from '../repositories/user-repository'
import { AuthService } from './auth-service'

class FakeUserRepository implements UserRepository {
  users: User[] = []

  findById(id: string) {
    return Promise.resolve(this.users.find((u) => u.id === id) || null)
  }

  findByEmail(email: string) {
    return Promise.resolve(this.users.find((u) => u.email === email) || null)
  }

  create(data: NewUser) {
    const user: User = { id: `u${this.users.length + 1}`, role: 'customer', ...data }
    this.users.push(user)
    return Promise.resolve(user)
  }
}

describe('AuthService', () => {
  it('cadastra cliente sem expor o hash', async () => {
    const service = new AuthService(new FakeUserRepository())
    const user = await service.register({
      name: 'Maria',
      email: 'maria@x.com',
      password: '12345678',
    })
    expect(user).toEqual({
      id: 'u1',
      name: 'Maria',
      email: 'maria@x.com',
      role: 'customer',
    })
  })

  it('recusa e-mail repetido', async () => {
    const service = new AuthService(new FakeUserRepository())
    await service.register({
      name: 'Maria',
      email: 'maria@x.com',
      password: '12345678',
    })
    await expect(
      service.register({
        name: 'Outra',
        email: 'maria@x.com',
        password: '12345678',
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'email_taken',
    })
  })

  it('faz login com a senha certa e recusa a errada', async () => {
    const service = new AuthService(new FakeUserRepository())
    await service.register({
      name: 'Maria',
      email: 'maria@x.com',
      password: '12345678',
    })
    const user = await service.login({
      email: 'maria@x.com',
      password: '12345678',
    })
    expect(user.email).toBe('maria@x.com')
    await expect(service.login({ email: 'maria@x.com', password: 'errada123' })).rejects.toMatchObject({
      status: 401,
      code: 'invalid_credentials',
    })
  })
})
