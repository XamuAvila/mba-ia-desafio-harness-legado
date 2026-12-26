import { describe, expect, it } from 'vitest'
import { AppError } from '../domain/errors'
import type { CurrentUser } from '../domain/ticket'
import type { AttachmentRepository } from '../repositories/attachment-repository'
import { AttachmentService } from './attachment-service'
import type { TicketService } from './ticket-service'

const ticket = { id: 't1', customerId: 'c1' }

const fakeTicketService = {
  getById: (user: CurrentUser, id: string) =>
    id !== ticket.id || (user.role === 'customer' && user.id !== ticket.customerId)
      ? Promise.reject(new AppError(404, 'not_found', 'Chamado não encontrado'))
      : Promise.resolve(ticket),
} as unknown as TicketService

const fakeAttachments: AttachmentRepository = {
  create: (data) => Promise.resolve({ id: 'att1', createdAt: new Date(), ...data }),
  findById: () => Promise.resolve(null),
}

describe('AttachmentService', () => {
  const service = new AttachmentService(fakeAttachments, fakeTicketService)

  const owner = { id: 'c1', role: 'customer' } as const
  const file = (size: number, mimetype: string) => ({
    size,
    mimetype,
    originalname: 'a',
    buffer: Buffer.from(''),
  })

  it('exige arquivo', async () => {
    await expect(service.upload(owner, 't1', undefined)).rejects.toMatchObject({
      status: 422,
    })
  })

  it('recusa arquivo maior que 5 MB', async () => {
    const upload = service.upload(owner, 't1', file(5 * 1024 * 1024 + 1, 'text/plain'))
    await expect(upload).rejects.toMatchObject({
      status: 413,
      code: 'file_too_large',
    })
  })

  it('recusa tipo não suportado', async () => {
    const upload = service.upload(owner, 't1', file(10, 'image/gif'))
    await expect(upload).rejects.toMatchObject({
      status: 415,
      code: 'unsupported_type',
    })
  })

  it('não deixa outro cliente enviar', async () => {
    const upload = service.upload({ id: 'c2', role: 'customer' }, 't1', undefined)
    await expect(upload).rejects.toMatchObject({ status: 404 })
  })
})
