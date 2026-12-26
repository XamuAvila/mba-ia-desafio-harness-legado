import type { GroupCount, TicketStatsRepository } from '../repositories/ticket-repository'

// Os zeros iniciais fixam as chaves (e a ordem) que a API sempre devolve.
function fill(zeros: Record<string, number>, rows: GroupCount[]) {
  for (const row of rows) {
    zeros[row.key || 'untriaged'] = row.count
  }
  return zeros
}

export class StatsService {
  private readonly tickets: TicketStatsRepository

  constructor(tickets: TicketStatsRepository) {
    this.tickets = tickets
  }

  async summary() {
    const groups = await this.tickets.countByGroups()
    return {
      byStatus: fill({ open: 0, in_progress: 0, resolved: 0 }, groups.byStatus),
      byCategory: fill({ billing: 0, technical: 0, account: 0, other: 0, untriaged: 0 }, groups.byCategory),
      byPriority: fill({ low: 0, medium: 0, high: 0, urgent: 0, untriaged: 0 }, groups.byPriority),
    }
  }
}
