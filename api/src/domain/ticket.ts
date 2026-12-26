export type Role = 'customer' | 'agent' | 'admin'

export type TicketStatus = 'open' | 'in_progress' | 'resolved'

export type TicketCategory = 'billing' | 'technical' | 'account' | 'other'

export type TicketPriority = 'low' | 'medium' | 'high' | 'urgent'

type TriageStatus = 'pending' | 'done' | 'failed'

export const TICKET_STATUSES: TicketStatus[] = ['open', 'in_progress', 'resolved']
export const TICKET_CATEGORIES: TicketCategory[] = ['billing', 'technical', 'account', 'other']
export const TICKET_PRIORITIES: TicketPriority[] = ['low', 'medium', 'high', 'urgent']

export interface Ticket {
  assigneeId: string | null
  category: TicketCategory | null
  createdAt: Date
  customerId: string
  description: string
  id: string
  priority: TicketPriority | null
  status: TicketStatus
  title: string
  triageStatus: TriageStatus
  updatedAt: Date
}

interface Reply {
  authorId: string
  body: string
  createdAt: Date
  id: string
  ticketId: string
}

export interface ReplyWithAuthor extends Reply {
  author: { id: string; name: string; role: Role }
}

export interface Attachment {
  createdAt: Date
  id: string
  mimeType: string
  originalName: string
  sizeBytes: number
  storedName: string
  ticketId: string
  uploaderId: string
}

export interface TicketDetails extends Ticket {
  attachments: Attachment[]
  replies: ReplyWithAuthor[]
}

export interface CurrentUser {
  id: string
  role: Role
}

export interface User extends CurrentUser {
  email: string
  name: string
  passwordHash: string
}

export function formatTicketRef(ticket: { id: string; title: string }) {
  return `#${ticket.id.slice(0, 8)} (${ticket.title})`
}
