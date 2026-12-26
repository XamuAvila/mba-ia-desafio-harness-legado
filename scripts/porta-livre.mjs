// Imprime uma porta livre: a preferida (da subida anterior) ou a primeira a partir da base.
// Testa IPv4 e IPv6, porque um serviço preso só em 127.0.0.1 ou só em ::1 também ocupa a porta.
import { createServer } from 'node:net'

const [base, preferida] = process.argv.slice(2).map(Number)

const livreEm = (port, host) =>
  new Promise((resolve) => {
    const server = createServer()
      .once('error', (err) => resolve(err.code !== 'EADDRINUSE' && err.code !== 'EACCES'))
      .once('listening', () => server.close(() => resolve(true)))
    server.listen({ port, host })
  })

async function livre(port) {
  for (const host of ['127.0.0.1', '::1', '0.0.0.0', '::']) {
    if (!(await livreEm(port, host))) return false
  }
  return true
}

const candidatas = [preferida, ...Array.from({ length: 200 }, (_, i) => base + i)].filter(Boolean)
for (const port of candidatas) {
  if (await livre(port)) {
    console.log(port)
    process.exit(0)
  }
}
console.error(`nenhuma porta livre a partir de ${base}`)
process.exit(1)
