// Confere o isolamento entre duas cópias no ar. Uso: node duas-copias.mjs <env-a> <env-b>
import { strict as assert } from 'node:assert'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const ler = (arquivo) =>
  Object.fromEntries(
    readFileSync(arquivo, 'utf8')
      .split('\n')
      .filter((l) => l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  )
const [a, b] = process.argv.slice(2).map(ler)

for (const chave of ['API_URL', 'WEB_URL', 'DATABASE_URL', 'UPLOAD_DIR']) {
  assert.notEqual(a[chave], b[chave], `${chave} igual nas duas cópias`)
}

async function pedir(env, caminho, { token, json, form, metodo } = {}) {
  const headers = { Origin: env.WEB_URL }
  if (token) headers.Authorization = `Bearer ${token}`
  if (json) headers['Content-Type'] = 'application/json'
  const res = await fetch(env.API_URL + caminho, {
    method: metodo ?? (json || form ? 'POST' : 'GET'),
    headers,
    body: form ?? (json && JSON.stringify(json)),
  })
  assert.equal(res.headers.get('access-control-allow-origin'), env.WEB_URL, 'CORS não aceita o front da cópia')
  const body = await res.json()
  assert.ok(res.ok, `${caminho}: ${res.status} ${JSON.stringify(body)}`)
  return body
}

async function triado(env, token, id) {
  for (let i = 0; i < 30; i++) {
    const t = await pedir(env, `/api/tickets/${id}`, { token })
    if (t.triageStatus !== 'pending') return t
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`chamado ${id} não foi triado em 15s`)
}

const chamado = { title: 'Fatura em dobro, urgente', description: 'Paguei duas vezes a mesma fatura.' }
const anexos = (dir) => (existsSync(dir) ? readdirSync(dir) : [])

for (const env of [a, b]) {
  const front = await fetch(env.WEB_URL)
  assert.ok(front.ok, `front ${env.WEB_URL} não responde`)
  const config = await (await fetch(`${env.WEB_URL}/src/config/env.ts`)).text()
  assert.ok(config.includes(env.API_URL), `front ${env.WEB_URL} não aponta para ${env.API_URL}`)
}

const login = async (env) =>
  (await pedir(env, '/api/auth/login', { json: { email: 'cliente@balcao.dev', password: 'Cliente@123' } })).token
const ta = await login(a)
const tb = await login(b)

const ticketA = await pedir(a, '/api/tickets', { token: ta, json: chamado })
const triadoA = await triado(a, ta, ticketA.id)
assert.deepEqual([triadoA.category, triadoA.priority], ['billing', 'urgent'])

const form = new FormData()
form.append('file', new Blob(['anexo da copia-a'], { type: 'text/plain' }), 'nota.txt')
const antesB = anexos(b.UPLOAD_DIR).length
const anexo = await pedir(a, `/api/tickets/${ticketA.id}/attachments`, { token: ta, form })
assert.ok(anexos(a.UPLOAD_DIR).includes(anexo.storedName), 'anexo não está na pasta da copia-a')
assert.equal(anexos(b.UPLOAD_DIR).length, antesB, 'anexo vazou para a pasta da copia-b')
const download = await fetch(`${a.API_URL}/api/attachments/${anexo.id}/download`, {
  headers: { Authorization: `Bearer ${ta}` },
})
assert.equal(await download.text(), readFileSync(join(a.UPLOAD_DIR, anexo.storedName), 'utf8'))

const listaB = await pedir(b, '/api/tickets', { token: tb })
assert.ok(!listaB.items.some((t) => t.id === ticketA.id), 'chamado da copia-a apareceu na copia-b')
const ticketB = await pedir(b, '/api/tickets', { token: tb, json: chamado })
assert.equal((await triado(b, tb, ticketB.id)).triageStatus, 'done')

console.log('isolamento entre as cópias: ok')
