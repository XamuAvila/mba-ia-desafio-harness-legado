import { describe, expect, it } from 'vitest'
import type { Ticket } from '../domain/ticket'
import type { TicketUpdate } from '../repositories/ticket-repository'
import { triagePending } from './triage-service'

const pending = (id: string, title: string) => ({ id, title, description: 'Cobrança duplicada' }) as Ticket

describe('triagePending', () => {
  it('grava a classificação e marca failed quando a IA falha', async () => {
    const updates: [string, TicketUpdate][] = []
    await triagePending({
      findPendingTriage: () => Promise.resolve([pending('1', 'Fatura'), pending('2', '[falha-ia]')]),
      update: (id, data) => {
        updates.push([id, data])
        return Promise.resolve(pending(id, ''))
      },
    })
    expect(updates).toEqual([
      ['1', { category: 'billing', priority: 'medium', triageStatus: 'done' }],
      ['2', { triageStatus: 'failed' }],
    ])
  })
})
