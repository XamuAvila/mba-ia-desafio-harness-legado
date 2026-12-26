import cors from 'cors'
import express from 'express'
import { settings } from '../config/settings'
import type { AttachmentService } from '../services/attachment-service'
import type { AuthService } from '../services/auth-service'
import type { StatsService } from '../services/stats-service'
import type { SuggestionService } from '../services/suggestion-service'
import type { TicketService } from '../services/ticket-service'
import { errorHandler, notFoundHandler } from './errors'
import { attachmentRoutes } from './routes/attachments'
import { authRoutes } from './routes/auth'
import { healthRoutes } from './routes/health'
import { statsRoutes } from './routes/stats'
import { ticketRoutes } from './routes/tickets'

interface AppServices {
  attachments: AttachmentService
  auth: AuthService
  checkDatabase: () => Promise<void>
  stats: StatsService
  suggestions: SuggestionService
  tickets: TicketService
}

export function createApp(services: AppServices) {
  const app = express()

  app.use(cors({ origin: settings.webOrigin }))
  app.use(express.json())

  app.use('/api/health', healthRoutes(services.checkDatabase))
  app.use('/api/auth', authRoutes(services.auth))
  app.use('/api/tickets', ticketRoutes(services))
  app.use('/api/attachments', attachmentRoutes(services.attachments))
  app.use('/api/stats', statsRoutes(services.stats))

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
