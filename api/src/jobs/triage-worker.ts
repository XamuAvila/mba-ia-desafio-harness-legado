import { settings } from '../config/settings'
import { ticketRepository } from '../repositories/ticket-repository'
import { triagePending } from '../services/triage-service'

const interval = settings.triageIntervalMs

async function loop() {
  try {
    await triagePending(ticketRepository)
  } catch (err) {
    console.log('erro no worker', err)
  }
  setTimeout(loop, interval)
}

console.log(`worker de triagem rodando a cada ${interval}ms`)
loop()
