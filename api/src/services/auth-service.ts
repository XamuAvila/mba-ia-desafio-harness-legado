import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { AppError } from '../domain/errors'
import type { User } from '../domain/ticket'
import type { UserRepository } from '../repositories/user-repository'

export const registerSchema = z.object({
  name: z.string().trim().min(1, 'Nome é obrigatório'),
  email: z.string().trim().toLowerCase().email('E-mail inválido'),
  password: z.string().min(8, 'A senha precisa ter pelo menos 8 caracteres'),
})

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase(),
  password: z.string(),
})

function serializeUser(user: User) {
  return { id: user.id, name: user.name, email: user.email, role: user.role }
}

const invalidCredentials = () => new AppError(401, 'invalid_credentials', 'E-mail ou senha inválidos')

export class AuthService {
  private readonly users: UserRepository

  constructor(users: UserRepository) {
    this.users = users
  }

  async register(input: z.infer<typeof registerSchema>) {
    const existing = await this.users.findByEmail(input.email)
    if (existing) {
      throw new AppError(409, 'email_taken', 'E-mail já cadastrado')
    }
    const passwordHash = await bcrypt.hash(input.password, 10)
    const user = await this.users.create({
      name: input.name,
      email: input.email,
      passwordHash,
      role: 'customer',
    })
    return serializeUser(user)
  }

  async login(input: z.infer<typeof loginSchema>) {
    const user = await this.users.findByEmail(input.email)
    if (!user) {
      throw invalidCredentials()
    }
    const ok = await bcrypt.compare(input.password, user.passwordHash)
    if (!ok) {
      throw invalidCredentials()
    }
    return serializeUser(user)
  }

  async me(id: string) {
    const user = await this.users.findById(id)
    if (!user) {
      throw new AppError(401, 'unauthorized', 'Usuário não encontrado')
    }
    return serializeUser(user)
  }
}
