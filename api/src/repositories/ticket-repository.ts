import type { Ticket, TicketDetails, TicketStatus } from '../domain/ticket'
import { prisma } from './prisma'

export interface TicketFilter {
  customerId?: string
  status?: TicketStatus
}

export type TicketUpdate = Partial<Pick<Ticket, 'status' | 'assigneeId' | 'category' | 'priority' | 'triageStatus'>>

export interface GroupCount {
  count: number
  key: string | null
}

interface TicketGroups {
  byCategory: GroupCount[]
  byPriority: GroupCount[]
  byStatus: GroupCount[]
}

export interface TicketRepository {
  create: (data: { title: string; description: string; customerId: string }) => Promise<Ticket>
  findById: (id: string) => Promise<Ticket | null>
  findByIdWithDetails: (id: string) => Promise<TicketDetails | null>
  list: (filter: TicketFilter, page: number, pageSize: number) => Promise<{ items: Ticket[]; total: number }>
  update: (id: string, data: TicketUpdate) => Promise<Ticket>
}

export interface TicketStatsRepository {
  countByGroups: () => Promise<TicketGroups>
}

export interface TriageRepository {
  findPendingTriage: (limit: number) => Promise<Ticket[]>
  update: (id: string, data: TicketUpdate) => Promise<Ticket>
}

export const ticketRepository: TicketRepository & TicketStatsRepository & TriageRepository = {
  create: (data) => prisma.ticket.create({ data }),

  findById: (id) => prisma.ticket.findUnique({ where: { id } }),

  findByIdWithDetails: (id) =>
    prisma.ticket.findUnique({
      where: { id },
      include: {
        replies: {
          orderBy: { createdAt: 'asc' },
          include: { author: { select: { id: true, name: true, role: true } } },
        },
        attachments: { orderBy: { createdAt: 'asc' } },
      },
    }),

  async list({ customerId, status }, page, pageSize) {
    const where = { customerId, status }
    const [items, total] = await Promise.all([
      prisma.ticket.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.ticket.count({ where }),
    ])
    return { items, total }
  },

  update: (id, data) => prisma.ticket.update({ where: { id }, data }),

  findPendingTriage: (limit) =>
    prisma.ticket.findMany({
      where: { triageStatus: 'pending' },
      orderBy: { createdAt: 'asc' },
      take: limit,
    }),

  async countByGroups() {
    const [status, category, priority] = await Promise.all([
      prisma.ticket.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.ticket.groupBy({ by: ['category'], _count: { _all: true } }),
      prisma.ticket.groupBy({ by: ['priority'], _count: { _all: true } }),
    ])
    return {
      byStatus: status.map((row) => ({
        key: row.status,
        count: row._count._all,
      })),
      byCategory: category.map((row) => ({
        key: row.category,
        count: row._count._all,
      })),
      byPriority: priority.map((row) => ({
        key: row.priority,
        count: row._count._all,
      })),
    }
  },
}
