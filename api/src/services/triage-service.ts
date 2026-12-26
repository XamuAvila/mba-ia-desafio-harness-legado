import type { Ticket } from '../domain/ticket'
import { classifyTicket } from '../integrations/ai-client'
import type { TriageRepository } from '../repositories/ticket-repository'

async function triage(tickets: TriageRepository, ticket: Ticket) {
  try {
    const { category, priority } = await classifyTicket(ticket)
    await tickets.update(ticket.id, {
      category,
      priority,
      triageStatus: 'done',
    })
    console.log(`chamado ${ticket.id} triado: ${category}/${priority}`)
  } catch (err) {
    console.log(`falha na triagem do chamado ${ticket.id}: ${(err as Error).message}`)
    await tickets.update(ticket.id, { triageStatus: 'failed' })
  }
}

// Um chamado por vez: a triagem segue a ordem de abertura e não dispara chamadas de IA em paralelo.
export async function triagePending(tickets: TriageRepository) {
  const pending = await tickets.findPendingTriage(10)
  await pending.reduce(async (previous, ticket) => {
    await previous
    await triage(tickets, ticket)
  }, Promise.resolve())
}
