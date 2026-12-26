import { apiFetch } from './client'

export interface Stats {
  byCategory: Record<string, number>
  byPriority: Record<string, number>
  byStatus: Record<string, number>
}

export function getStats() {
  return apiFetch<Stats>('/stats')
}
