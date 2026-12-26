import type { ReplyWithAuthor } from '../domain/ticket'
import { prisma } from './prisma'

export interface ReplyRepository {
  create: (data: { ticketId: string; authorId: string; body: string }) => Promise<ReplyWithAuthor>
}

export const replyRepository: ReplyRepository = {
  create: (data) =>
    prisma.reply.create({
      data,
      include: { author: { select: { id: true, name: true, role: true } } },
    }),
}
