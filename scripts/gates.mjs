#!/usr/bin/env node
// Comando único de gates: roda todas as verificações, sem parar na primeira falha,
// e termina com uma linha "<ID> <arquivo>" por violação.
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix, relative, resolve, sep } from 'node:path'
import { envRead, references } from './analise.mjs'

const ROOT = resolve(import.meta.dirname, '..')
const violations = new Map()

function add(id, file, detail) {
  const key = `${id} ${file.split(sep).join('/')}`
  // Vence o menor detalhe, não o primeiro a chegar: a saída não muda com a ordem em que as ferramentas terminam.
  const current = violations.get(key)
  if (current === undefined || detail.localeCompare(current, 'en', { numeric: true }) < 0) violations.set(key, detail)
}

const run = (bin, args, cwd = ROOT) =>
  new Promise((done) => {
    const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' }
    execFile(bin, args, { cwd, env, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) =>
      done({ code: err ? 1 : 0, stdout, output: `${stdout}${stderr}`.trim() || String(err?.message ?? '') }),
    )
  })

const tool = (dir, name) => join(ROOT, dir, 'node_modules', '.bin', name)

function json(result, id, file) {
  try {
    return JSON.parse(result.stdout)
  } catch {
    add(id, file, result.output.slice(0, 2000))
    return null
  }
}

// Arquivos de código do git (inclusive os novos, ainda não adicionados). Passar a lista explícita
// impede que os ignores embutidos dos presets (build/, *.gen.*) escondam arquivo de src/.
const sources = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', 'api', 'web'], {
  cwd: ROOT,
  encoding: 'utf8',
})
  .split('\n')
  .filter((f) => /\.([cm]?[jt]sx?|css)$/.test(f) && existsSync(join(ROOT, f)))

async function types(dir) {
  // --skipLibCheck false: o tsconfig pula todo .d.ts, inclusive os de src/. Erro de biblioteca não é do projeto.
  const args = ['--noEmit', '-p', 'tsconfig.json', '--pretty', 'false', '--skipLibCheck', 'false']
  const result = await run(tool(dir, 'tsc'), args, join(ROOT, dir))
  let found = false
  for (const [line, file] of result.output.matchAll(/^(.+?)\(\d+,\d+\): error TS\d+.*$/gm)) {
    found = true
    if (!file.includes('node_modules/')) add('G1', relative(ROOT, resolve(ROOT, dir, file)), line)
  }
  // Erro sem arquivo (opção ou tipo global que falta) também reprova.
  const global = result.output.match(/^error TS\d+.*$/m)
  if (global || (result.code !== 0 && !found)) add('G1', `${dir}/tsconfig.json`, global?.[0] ?? result.output)
}

async function tests() {
  const tmp = mkdtempSync(join(tmpdir(), 'gates-'))
  const report = join(tmp, 'vitest.json')
  const args = ['run', '--allowOnly=false', '--reporter=default', '--reporter=json', `--outputFile.json=${report}`]
  const result = await run(tool('api', 'vitest'), args, join(ROOT, 'api'))
  let found = false
  if (existsSync(report)) {
    for (const suite of JSON.parse(readFileSync(report, 'utf8')).testResults) {
      if (suite.status !== 'failed') continue
      found = true
      const failures = suite.assertionResults.flatMap((a) => a.failureMessages)
      add('G3', relative(ROOT, suite.name), (failures[0] || suite.message || '').split('\n')[0])
    }
  }
  // Erro fora de um teste (ex.: promise rejeitada solta) só aparece no texto do reporter padrão.
  for (const [, file] of result.output.matchAll(/originated in "([^"]+)" test file/g)) {
    found = true
    add('G3', `api/${file}`, 'erro não tratado durante o teste')
  }
  if (result.code !== 0 && !found) add('G3', 'api/vitest.config.mts', result.output.slice(0, 2000))
  rmSync(tmp, { recursive: true, force: true })
}

async function lint() {
  const result = await run(tool('.', 'biome'), ['check', '--reporter=json', '--max-diagnostics=100000', ...sources])
  const report = json(result, 'G2', 'biome.json')
  if (!report) return
  let found = false
  for (const d of report.diagnostics) {
    if (d.severity === 'information' || d.severity === 'info' || d.severity === 'hint') continue
    const file = d.location?.path ?? 'biome.json'
    let id = 'G2'
    if (d.category === 'plugin') id = d.message.match(/^([A-Z]\d+):/)?.[1] ?? 'G2'
    else if (d.category.endsWith('/noImportCycles')) id = 'G9'
    found = true
    add(id, file, `${d.location?.start?.line ?? 0} ${d.category}: ${d.message}`)
  }
  // Biome que falha sem apontar arquivo (config quebrada, plugin que não carrega) também derruba o gate. A conta é
  // só dele: outra ferramenta pode já ter acusado o mesmo arquivo com o mesmo ID.
  if (result.code !== 0 && !found) add('G2', 'biome.json', result.output.slice(0, 2000))
}

// R3: comentário de supressão esconde violação das outras regras.
function suppressions() {
  for (const file of sources) {
    const match = readFileSync(join(ROOT, file), 'utf8').match(/eslint-disable|biome-ignore|@ts-(ignore|expect-error|nocheck)/)
    if (match) add('R3', file, `comentário de supressão: ${match[0]}`)
  }
}

// G5: fora de src/config/ não há leitura de ambiente, seja qual for a escrita.
function environment() {
  for (const file of sources) {
    if (!/^(api|web)\/src\/(?!config\/)/.test(file) || file.endsWith('.css')) continue
    const line = envRead(file, readFileSync(join(ROOT, file), 'utf8'))
    if (line !== null) add('G5', file, `${line} leia variáveis de ambiente só em src/config/`)
  }
}

async function layers() {
  const args = ['--config', '.dependency-cruiser.cjs', '--output-type', 'json', ...sources.filter((f) => !f.endsWith('.css'))]
  const result = await run(tool('.', 'depcruise'), args)
  const report = json(result, 'G9', '.dependency-cruiser.cjs')
  for (const v of report?.summary.violations ?? []) {
    add(v.rule.name, v.from, `importa ${v.to}${v.cycle ? ` (ciclo: ${v.cycle.map((c) => c.name).join(' -> ')})` : ''}`)
  }
}

const UNUSED = ['files', 'dependencies', 'devDependencies', 'optionalPeerDependencies', 'exports', 'types']
const UNUSED_MORE = ['nsExports', 'nsTypes', 'enumMembers', 'namespaceMembers']

// G10: o knip só olha código. Estilo, imagem e outros arquivos de src/ precisam ser alcançados a partir dele.
function assets() {
  const all = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', 'api/src', 'web/src'], {
    cwd: ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((f) => f && existsSync(join(ROOT, f)))
  const isCode = (f) => /\.[cm]?[jt]sx?$/.test(f)
  const known = new Set(all)
  // Parte do código que o knip considera em uso (e do index.html) e segue as referências.
  const used = new Set(all.filter((f) => isCode(f) && !violations.has(`G10 ${f}`)))
  if (existsSync(join(ROOT, 'web/index.html'))) used.add('web/index.html')
  // Um Set percorrido com for...of também visita o que é acrescentado durante o laço.
  for (const file of used) {
    for (const reference of references(file, readFileSync(join(ROOT, file), 'utf8'))) {
      const path = reference.split(/[?#]/)[0]
      let target = null
      if (path.startsWith('.')) target = posix.join(posix.dirname(file), path)
      else if (path.startsWith('/')) target = posix.join(file.split('/')[0], path)
      if (known.has(target)) used.add(target)
    }
  }
  for (const file of all) {
    if (!(isCode(file) || used.has(file))) add('G10', file, 'arquivo sem uso')
  }
}

async function deadCode(dir) {
  const result = await run(tool('.', 'knip'), ['--directory', dir, '--reporter', 'json', '--no-progress'])
  const report = json(result, 'G10', `${dir}/package.json`)
  if (!report) return
  for (const issue of report.issues) {
    const file = `${dir}/${issue.file}`
    for (const kind of [...UNUSED, ...UNUSED_MORE]) {
      for (const item of [issue[kind] ?? []].flat()) {
        if (kind === 'files') add('G10', file, 'arquivo sem uso')
        else if (kind.toLowerCase().endsWith('dependencies')) add('G10', `${file} ${item.name}`, 'dependência sem uso')
        else add('G10', file, `export sem uso: ${item.name}`)
      }
    }
  }
}

suppressions()
environment()
await Promise.all([types('api'), types('web'), tests(), lint(), layers(), deadCode('api'), deadCode('web')])
assets()

const sorted = [...violations.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
if (sorted.length === 0) {
  console.log('Gates ok: nenhuma violação.')
} else {
  console.log('Detalhes:')
  for (const key of sorted) console.log(`  ${key}: ${violations.get(key)}`)
  console.log(`\nViolações (${sorted.length}):`)
  for (const key of sorted) console.log(key)
  process.exitCode = 1
}
