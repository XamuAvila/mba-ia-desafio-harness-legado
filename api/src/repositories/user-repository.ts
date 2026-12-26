import type { Role, User } from '../domain/ticket'
import { prisma } from './prisma'

export interface NewUser {
  email: string
  name: string
  passwordHash: string
  role?: Role
}

export interface UserRepository {
  create: (data: NewUser) => Promise<User>
  findByEmail: (email: string) => Promise<User | null>
  findById: (id: string) => Promise<User | null>
}

export const userRepository: UserRepository = {
  findById: (id) => prisma.user.findUnique({ where: { id } }),
  findByEmail: (email) => prisma.user.findUnique({ where: { email } }),
  create: (data) => prisma.user.create({ data }),
}
