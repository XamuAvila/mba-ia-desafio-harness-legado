#!/usr/bin/env node
// Comando único de gates: roda todas as verificações, sem parar na primeira falha,
// e termina com uma linha "<ID> <arquivo>" por violação.
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { tmpdir } from 'node:os'
import { join, posix, relative, resolve, sep } from 'node:path'
import { configNames, constantPort, envRead, isModuleDeclaration, references } from './analise.mjs'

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

// Arquivos do git, inclusive os novos. Com -z, porque sem ele nome com acento volta escapado e some dos gates.
const gitFiles = (...args) =>
  execFileSync('git', ['ls-files', '-z', '-co', ...args], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter((f) => f && existsSync(join(ROOT, f)))

// Em src/ o .gitignore não vale: um node_modules/ ou .env/ ali dentro esconderia código.
const inSrc = gitFiles('--exclude=.DS_Store', '--', 'api/src', 'web/src')
const files = [...new Set([...gitFiles('--exclude-standard', '--', 'api', 'web'), ...inSrc])]

// Passar a lista explícita impede que os ignores embutidos dos presets (build/, *.gen.*) escondam arquivo de src/.
const sources = files.filter((f) => /\.([cm]?[jt]sx?|css)$/i.test(f))
const isCode = (f) => /\.[cm]?[jt]sx?$/i.test(f)

async function types(dir) {
  // --skipLibCheck false: o tsconfig pula todo .d.ts, inclusive os de src/. Erro de biblioteca não é do projeto.
  // --listFiles: o include do tsconfig não pega arquivo oculto, node_modules/ nem o .tsx ao lado de um .ts igual.
  const args = ['--noEmit', '-p', 'tsconfig.json', '--pretty', 'false', '--skipLibCheck', 'false']
  args.push('--allowJs', '--checkJs', '--listFiles')
  const result = await run(tool(dir, 'tsc'), args, join(ROOT, dir))
  let found = false
  for (const [line, file] of result.output.matchAll(/^(.+?)\(\d+,\d+\): error TS\d+.*$/gm)) {
    found = true
    if (!file.includes('node_modules/')) add('G1', relative(ROOT, resolve(ROOT, dir, file)), line)
  }
  // Erro sem arquivo (opção ou tipo global que falta) também reprova.
  const global = result.output.match(/^error TS\d+.*$/m)
  if (global || (result.code !== 0 && !found)) add('G1', `${dir}/tsconfig.json`, global?.[0] ?? result.output)
  const listed = result.output.split('\n').filter((line) => line.startsWith('/'))
  const read = new Set(listed.map((line) => relative(ROOT, line).split(sep).join('/')))
  for (const file of inSrc) {
    if (read.size > 0 && file.startsWith(`${dir}/`) && isCode(file) && !read.has(file)) {
      add('G1', file, 'arquivo fora da checagem de tipos')
    }
  }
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
  for (const file of files.filter((f) => /\/\.?biome\.jsonc?$/.test(f))) {
    add('G2', file, 'configuração do Biome fora da raiz muda as regras da pasta')
  }
}

// R3: comentário de supressão esconde violação das outras regras.
function suppressions() {
  for (const file of sources) {
    const text = readFileSync(join(ROOT, file), 'utf8')
    // O TypeScript aceita @ts-nocheck em qualquer caixa; @public, @beta e @alias calam o knip sobre um export.
    const match =
      text.match(/eslint-disable|biome-ignore|@ts-(?:ignore|expect-error|nocheck)/i) ??
      text.match(/\/\*\*(?:(?!\*\/)[^])*?(@(?:public|beta|alias))\b/)
    if (match) add('R3', file, `comentário de supressão: ${match[1] ?? match[0]}`)
  }
}

// G5: fora de src/config/ não há leitura de ambiente, seja qual for a escrita. R2: nem porta fixa em constante.
function environment() {
  for (const file of sources) {
    if (!/^(api|web)\/src\/(?!config\/)/.test(file) || file.endsWith('.css')) continue
    const text = readFileSync(join(ROOT, file), 'utf8')
    const line = envRead(file, text)
    if (line !== null) add('G5', file, `${line} ambiente, e carga ou código que o esconda, só em src/config/`)
    const port = constantPort(file, text)
    if (port !== null) add('R2', file, `${port} porta fixa só em src/config/`)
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

// Referência com * ou {a,b} (import.meta.glob, template em new URL) vale para todos os arquivos que casam.
function matching(pattern, all) {
  const source = pattern.replace(/[.+^$()|[\]\\?]/g, '\\$&').replace(/\{([^}]*)\}/g, (_, list) => `(${list.replaceAll(',', '|')})`)
  const regex = new RegExp(`^${source.replace(/\*\*\/|\*\*?/g, (s) => ({ '**/': '(.*/)?', '**': '.*', '*': '[^/]*' })[s])}$`)
  return all.filter((f) => regex.test(f))
}

// G10: o knip só olha código, e nem todo. Estilo, imagem, declaração de tipos e outros arquivos de src/ precisam
// ser alcançados a partir dele.
function assets() {
  const read = (file) => readFileSync(join(ROOT, file), 'utf8')
  // .d.ts com import ou export é um módulo como outro qualquer: sem quem o importe, está sem uso.
  const isDeadEnd = (f) => /\.d\.([^/]*\.)?[cm]?ts$/i.test(f) && isModuleDeclaration(f, read(f))
  // Parte do código que o knip considera em uso (e do index.html) e segue as referências.
  const used = new Set(inSrc.filter((f) => isCode(f) && !isDeadEnd(f) && violations.get(`G10 ${f}`) !== 'arquivo sem uso'))
  if (existsSync(join(ROOT, 'web/index.html'))) used.add('web/index.html')
  // Um Set percorrido com for...of também visita o que é acrescentado durante o laço.
  for (const file of used) {
    for (const reference of references(file, read(file))) {
      const path = reference.split(/[?#]/)[0]
      let target = null
      if (path.startsWith('.')) target = posix.join(posix.dirname(file), path)
      else if (path.startsWith('/')) target = posix.join(file.split('/')[0], path)
      if (target === null) continue
      const candidates = [target, `${target}.d.ts`, `${target}/index.d.ts`]
      const found = /[*{]/.test(target) ? matching(target, inSrc) : candidates.filter((c) => inSrc.includes(c))
      for (const item of found) used.add(item)
    }
  }
  for (const file of inSrc) {
    if (!used.has(file) && (!isCode(file) || isDeadEnd(file))) add('G10', file, 'arquivo sem uso')
  }
}

const SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
// Fora de src/, onde um pacote pode ser citado só pelo nome (ex.: environment: 'jsdom').
const CONFIG = /^(api|web)\/(?!src\/)(.*\/)?([^/]+\.config\.([cm]?[jt]s|json)|tsconfig[^/]*\.json|\.[^/]+rc(\.[cm]?js|\.json)?)$/

// Palavra de comando de cada trecho dos scripts do package.json, e o que o node carrega por nome.
function commands(scripts) {
  const run = new Set()
  const loaded = []
  for (const script of scripts) {
    for (const part of script.split(/&&|\|\||\s--\s|[;|&"'()]/)) {
      const words = part.trim().split(/\s+/)
      while (words.length > 0 && /^(\w+=.*|-.*|npx|cross-env|dotenv|env|exec)$/.test(words[0])) words.shift()
      if (words.length > 0) run.add(words[0].split('/').pop())
    }
    for (const [, name] of script.matchAll(/(?:^|\s)(?:--import|--require|--loader|-r)[\s=]+([^\s"']+)/g)) loaded.push(name)
  }
  return { run, loaded }
}

// Nomes dos binários que o pacote instalado declara.
function binaries(dir, name) {
  const installed = [`${dir}/node_modules`, 'node_modules'].map((base) => join(ROOT, base, name, 'package.json'))
  const file = installed.find(existsSync)
  if (!file) return []
  const { bin } = JSON.parse(readFileSync(file, 'utf8'))
  if (!bin) return []
  return typeof bin === 'string' ? [name.split('/').pop()] : Object.keys(bin)
}

// G10: toda dependência declarada, em qualquer seção, precisa de um uso no projeto. O knip sozinho dá como usada a
// que é par (peerDependencies) de um pacote em uso, mesmo que ninguém a use.
function dependencies(dir) {
  const file = `${dir}/package.json`
  const read = (path) => readFileSync(join(ROOT, path), 'utf8')
  const manifest = json({ stdout: read(file), output: 'package.json inválido' }, 'G10', file)
  if (!manifest) return
  const own = (list) => list.filter((f) => f.startsWith(`${dir}/`))
  const { run, loaded } = commands(Object.values(manifest.scripts ?? {}))
  const named = [
    ...loaded,
    ...own(files).filter((f) => CONFIG.test(f)).flatMap((f) => configNames(f, read(f))),
    ...own(sources).flatMap((f) => {
      const found = references(f, read(f))
      // No CSS a referência sem ./ pode ser pacote, e references() a devolve como caminho.
      return f.endsWith('.css') ? found.map((r) => r.replace(/^(\.\/)?~?/, '')) : found
    }),
  ]
  const isUsed = (name) => {
    if (named.some((r) => r === name || r.startsWith(`${name}/`))) return true
    if (binaries(dir, name).some((bin) => run.has(bin))) return true
    if (!name.startsWith('@types/')) return false
    // @types/node vale pelos módulos do Node; @types/a__b é do @a/b.
    const typed = name.slice('@types/'.length)
    if (typed === 'node') return named.some((r) => isBuiltin(r))
    return isUsed(typed.includes('__') ? `@${typed.replace('__', '/')}` : typed)
  }
  const declared = new Set(SECTIONS.flatMap((section) => Object.keys(manifest[section] ?? {})))
  for (const name of declared) {
    if (!isUsed(name)) add('G10', `${file} ${name}`, 'dependência sem uso')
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
dependencies('api')
dependencies('web')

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
