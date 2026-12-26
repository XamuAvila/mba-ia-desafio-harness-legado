import { settings } from './config/settings'
import { app } from './http/app'

const { port } = settings

app.listen(port, () => {
  console.log(`API rodando em http://localhost:${port}`)
})
