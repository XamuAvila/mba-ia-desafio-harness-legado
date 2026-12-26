import { describe, expect, it } from 'vitest'
import { StatsService } from './stats-service'

describe('StatsService', () => {
  it('devolve todas as chaves e junta o que não tem triagem em untriaged', async () => {
    const service = new StatsService({
      countByGroups: () =>
        Promise.resolve({
          byStatus: [{ key: 'open', count: 2 }],
          byCategory: [{ key: null, count: 2 }],
          byPriority: [{ key: 'urgent', count: 2 }],
        }),
    })
    expect(await service.summary()).toEqual({
      byStatus: { open: 2, in_progress: 0, resolved: 0 },
      byCategory: {
        billing: 0,
        technical: 0,
        account: 0,
        other: 0,
        untriaged: 2,
      },
      byPriority: { low: 0, medium: 0, high: 0, urgent: 2, untriaged: 0 },
    })
  })
})
