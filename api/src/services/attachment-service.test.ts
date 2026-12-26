import { describe, expect, it } from 'vitest'
import { AttachmentService } from './attachment-service'
import { TicketService } from './ticket-service'

function fakeTicketService(ticket: any) {
  return {
    getById: async (user: any, id: string) => {
      if (id !== ticket.id || (user.role === 'customer' && user.id !== ticket.customerId)) {
        const { AppError } = await import('../domain/errors')
        throw new AppError(404, 'not_found', 'Chamado não encontrado')
      }
      return ticket
    },
  } as unknown as TicketService
}

const fakeAttachments = {
  create: async (data: any) => ({ id: 'att1', createdAt: new Date(), ...data }),
  findById: async () => null,
}

const ticket = { id: 't1', customerId: 'c1' }

describe('AttachmentService', () => {
  const service = new AttachmentService(fakeAttachments, fakeTicketService(ticket))

  const owner = { id: 'c1', role: 'customer' } as const
  const file = (size: number, mimetype: string) => ({ size, mimetype, originalname: 'a', buffer: Buffer.from('') })

  it('exige arquivo', async () => {
    await expect(service.upload(owner, 't1', undefined)).rejects.toMatchObject({ status: 422 })
  })

  it('recusa arquivo maior que 5 MB', async () => {
    const upload = service.upload(owner, 't1', file(5 * 1024 * 1024 + 1, 'text/plain'))
    await expect(upload).rejects.toMatchObject({ status: 413, code: 'file_too_large' })
  })

  it('recusa tipo não suportado', async () => {
    const upload = service.upload(owner, 't1', file(10, 'image/gif'))
    await expect(upload).rejects.toMatchObject({ status: 415, code: 'unsupported_type' })
  })

  it('não deixa outro cliente enviar', async () => {
    const upload = service.upload({ id: 'c2', role: 'customer' }, 't1', undefined)
    await expect(upload).rejects.toMatchObject({ status: 404 })
  })
})
