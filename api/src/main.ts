// Composição: aqui os repositórios viram serviços, para http/ não precisar conhecê-los.
import { settings } from './config/settings'
import { createApp } from './http/app'
import { attachmentRepository } from './repositories/attachment-repository'
import { checkDatabase } from './repositories/health-repository'
import { replyRepository } from './repositories/reply-repository'
import { ticketRepository } from './repositories/ticket-repository'
import { userRepository } from './repositories/user-repository'
import { AttachmentService } from './services/attachment-service'
import { AuthService } from './services/auth-service'
import { StatsService } from './services/stats-service'
import { SuggestionService } from './services/suggestion-service'
import { TicketService } from './services/ticket-service'

const tickets = new TicketService(ticketRepository, replyRepository)

const app = createApp({
  auth: new AuthService(userRepository),
  tickets,
  attachments: new AttachmentService(attachmentRepository, tickets),
  suggestions: new SuggestionService(tickets, userRepository),
  stats: new StatsService(ticketRepository),
  checkDatabase,
})

const { port } = settings

app.listen(port, () => {
  console.log(`API rodando em http://localhost:${port}`)
})
