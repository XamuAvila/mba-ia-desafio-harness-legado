import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { settings } from '../config/settings'
import { AppError } from '../domain/errors'
import type { CurrentUser } from '../domain/ticket'
import type { AttachmentRepository } from '../repositories/attachment-repository'
import type { TicketService } from './ticket-service'

const { uploadDir } = settings

const MAX_SIZE = 5 * 1024 * 1024
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'application/pdf', 'text/plain']

export interface UploadedFile {
  buffer: Buffer
  mimetype: string
  originalname: string
  size: number
}

export class AttachmentService {
  private readonly attachments: AttachmentRepository
  private readonly tickets: TicketService

  constructor(attachments: AttachmentRepository, tickets: TicketService) {
    this.attachments = attachments
    this.tickets = tickets
  }

  async upload(user: CurrentUser, ticketId: string, file: UploadedFile | undefined) {
    await this.tickets.getById(user, ticketId)

    if (!file) {
      throw new AppError(422, 'validation_error', 'Envie o arquivo no campo file')
    }
    if (file.size > MAX_SIZE) {
      throw new AppError(413, 'file_too_large', 'O arquivo pode ter no máximo 5 MB')
    }
    if (!ALLOWED_TYPES.includes(file.mimetype)) {
      throw new AppError(415, 'unsupported_type', 'Tipo de arquivo não suportado')
    }

    fs.mkdirSync(uploadDir, { recursive: true })
    const storedName = crypto.randomUUID() + path.extname(file.originalname)
    fs.writeFileSync(path.join(uploadDir, storedName), file.buffer)

    return this.attachments.create({
      ticketId,
      uploaderId: user.id,
      originalName: file.originalname,
      storedName,
      mimeType: file.mimetype,
      sizeBytes: file.size,
    })
  }

  async getForDownload(user: CurrentUser, attachmentId: string) {
    const attachment = await this.attachments.findById(attachmentId)
    if (!attachment) {
      throw new AppError(404, 'not_found', 'Anexo não encontrado')
    }
    try {
      await this.tickets.getById(user, attachment.ticketId)
    } catch (err) {
      // Quem não vê o chamado recebe o mesmo 404 de anexo inexistente.
      throw new AppError(404, 'not_found', 'Anexo não encontrado', { cause: err })
    }
    return {
      attachment,
      filePath: path.join(uploadDir, attachment.storedName),
    }
  }
}
