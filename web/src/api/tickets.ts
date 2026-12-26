import { API_URL } from '../config/env'
import { apiFetch, getToken } from './client'
import type { TicketCategory, TicketPriority, TicketStatus, TriageStatus } from './types'

export interface Ticket {
  assigneeId: string | null
  category: TicketCategory | null
  createdAt: string
  customerId: string
  description: string
  id: string
  priority: TicketPriority | null
  status: TicketStatus
  title: string
  triageStatus: TriageStatus
  updatedAt: string
}

export interface Reply {
  author: { id: string; name: string; role: string }
  authorId: string
  body: string
  createdAt: string
  id: string
  ticketId: string
}

export interface Attachment {
  createdAt: string
  id: string
  mimeType: string
  originalName: string
  sizeBytes: number
  ticketId: string
}

export type TicketDetail = Ticket & {
  replies: Reply[]
  attachments: Attachment[]
}

export interface TicketPage {
  items: Ticket[]
  page: number
  pageSize: number
  total: number
}

export function listTickets(status: string, page: number) {
  const params = new URLSearchParams()
  if (status) {
    params.set('status', status)
  }
  params.set('page', String(page))
  return apiFetch<TicketPage>(`/tickets?${params}`)
}

export function getTicket(id: string) {
  return apiFetch<TicketDetail>(`/tickets/${id}`)
}

export function createTicket(title: string, description: string) {
  return apiFetch<Ticket>('/tickets', {
    method: 'POST',
    body: JSON.stringify({ title, description }),
  })
}

export function assignTicket(id: string) {
  return apiFetch<Ticket>(`/tickets/${id}/assign`, { method: 'POST' })
}

export function resolveTicket(id: string) {
  return apiFetch<Ticket>(`/tickets/${id}/resolve`, { method: 'POST' })
}

export function addReply(id: string, body: string) {
  return apiFetch<Reply>(`/tickets/${id}/replies`, {
    method: 'POST',
    body: JSON.stringify({ body }),
  })
}

export function suggestReply(id: string) {
  return apiFetch<{ suggestion: string }>(`/tickets/${id}/suggest-reply`, {
    method: 'POST',
  })
}

export async function uploadAttachment(id: string, file: File) {
  const form = new FormData()
  form.append('file', file)
  const res = await fetch(`${API_URL}/api/tickets/${id}/attachments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${getToken()}` },
    body: form,
  })
  const data = await res.json()
  if (!res.ok) {
    throw new Error(data.message || 'Falha no upload')
  }
  return data as Attachment
}
