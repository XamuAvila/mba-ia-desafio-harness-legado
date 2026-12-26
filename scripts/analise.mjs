// Análise da árvore sintática para o que casar padrão de texto não fecha.
import ts from 'typescript'

const PROCESS_MODULE = /^(node:)?process$/
const LOADERS = /(^|\.)(require|import|getBuiltinModule)$/
const GLOBALS = new Set(['globalThis', 'global', 'window', 'self'])
const META_OK = new Set(['url', 'hot', 'glob'])
// Membros de process que entregam o ambiente, ou o próprio process de novo.
const PROCESS_DENIED = new Set(['env', 'report', 'mainModule', 'binding', 'getBuiltinModule'])
// Caminho relativo até um arquivo .env: importá-lo é ler o ambiente.
const ENV_FILE = /^\.{0,2}\/(.*\/)?\.env[^/]*$/

function walk(node, visit) {
  visit(node)
  ts.forEachChild(node, (child) => walk(child, visit))
}

const parse = (file, text) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)

// Nome de propriedade, chave ou `declare global`: não lê o global de mesmo nome.
function isOnlyName(node) {
  const { parent } = node
  if (ts.isQualifiedName(parent)) return parent.right === node
  return (
    parent.name === node &&
    (ts.isPropertyAccessExpression(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent) ||
      ts.isEnumMember(parent) ||
      ts.isJsxAttribute(parent) ||
      ts.isModuleDeclaration(parent))
  )
}

// `objeto.nome`, com o nome escrito no código (também em `typeof objeto.nome`).
function member(node) {
  const { parent } = node
  if (ts.isPropertyAccessExpression(parent) && parent.expression === node) return parent.name.text
  return ts.isQualifiedName(parent) && parent.left === node ? parent.right.text : null
}

const isWrapper = (node) =>
  ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)

// globalThis, window e as cadeias como globalThis.globalThis.
function isGlobalObject(node) {
  if (isWrapper(node)) return isGlobalObject(node.expression)
  if (ts.isIdentifier(node)) return GLOBALS.has(node.text)
  return ts.isPropertyAccessExpression(node) && GLOBALS.has(node.name.text) && isGlobalObject(node.expression)
}

// Carregar o módulo process (import, export ... from, require, import()) dá o mesmo objeto que o global.
function loadsProcess(node) {
  if (!(ts.isStringLiteralLike(node) && PROCESS_MODULE.test(node.text))) return false
  if (node.text.startsWith('node:')) return true
  let { parent } = node
  while (isWrapper(parent)) parent = parent.parent
  if (ts.isCallExpression(parent)) {
    return parent.expression.kind === ts.SyntaxKind.ImportKeyword || LOADERS.test(parent.expression.getText())
  }
  return (
    ts.isImportDeclaration(parent) ||
    ts.isExportDeclaration(parent) ||
    ts.isExternalModuleReference(parent) ||
    ts.isLiteralTypeNode(parent)
  )
}

// process só passa como `process.<nome>`, fora os nomes que entregam o ambiente.
const allowed = (node) => member(node) !== null && !PROCESS_DENIED.has(member(node))

function readsEnv(node) {
  // import.meta: só .url, .hot e .glob; `?.`, apelido, espalhamento ou parênteses contam como leitura.
  if (ts.isMetaProperty(node)) return node.keywordToken === ts.SyntaxKind.ImportKeyword && !META_OK.has(member(node))
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text === 'process' && isGlobalObject(node.expression) && !allowed(node)
  }
  if (ts.isElementAccessExpression(node)) {
    const { argumentExpression: key } = node
    return isGlobalObject(node.expression) && ts.isStringLiteralLike(key) && key.text === 'process'
  }
  if (ts.isIdentifier(node)) {
    if (isOnlyName(node)) return false
    if (node.text === 'process') return !allowed(node)
    if (node.text !== 'globalThis' && node.text !== 'global') return false
    // globalThis guardado, passado adiante ou indexado esconde o process.
    let chain = node
    while (GLOBALS.has(member(chain))) chain = chain.parent
    return member(chain) === null && !ts.isTypeQueryNode(chain.parent)
  }
  return loadsProcess(node) || (ts.isStringLiteralLike(node) && ENV_FILE.test(node.text))
}

// Linha da primeira leitura do ambiente, ou null.
export function envRead(file, text) {
  const source = parse(file, text)
  let found = null
  walk(source, (node) => {
    if (found === null && readsEnv(node)) found = source.getLineAndCharacterOfPosition(node.getStart()).line + 1
  })
  return found
}

const capture = (text, ...patterns) => patterns.flatMap((p) => [...text.matchAll(p)].map((m) => m[1]))
// Módulo (import ou export) sem `declare global` nem `declare module`: só vale se alguém o importar.
export function isModuleDeclaration(file, text) {
  const source = parse(file, text)
  return ts.isExternalModule(source) && !source.statements.some(ts.isModuleDeclaration)
}

const isGlob = (callee) => callee === 'import.meta.glob'
const isImportMetaUrl = (node) => node?.getText().replace(/\s/g, '') === 'import.meta.url'

// Caminhos que um arquivo referencia: import, export from, require, new URL, @import, url() e src/href.
export function references(file, text) {
  if (/\.(css|scss|sass|less)$/.test(file)) {
    return capture(
      text.replace(/\/\*[\s\S]*?\*\//g, ''),
      /(?:@import\s+|\bfrom\s+)["']([^"']+)["']/g,
      /url\(\s*["']?([^"')]+?)["']?\s*\)/g,
    ).map((path) => (/^[./]/.test(path) ? path : `./${path}`))
  }
  if (file.endsWith('.html')) {
    return capture(text.replace(/<!--[\s\S]*?-->/g, ''), /\b(?:src|href)\s*=\s*["']([^"']+)["']/g)
  }
  const found = []
  const push = (node) => {
    if (!node) return
    if (ts.isStringLiteralLike(node)) found.push(node.text)
    // `./bandeiras/${pais}.svg` vale para qualquer arquivo que case.
    else if (ts.isTemplateExpression(node)) {
      found.push(node.head.text + node.templateSpans.map((span) => `*${span.literal.text}`).join(''))
    } else if (ts.isArrayLiteralExpression(node)) node.elements.forEach(push)
  }
  walk(parse(file, text), (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) push(node.moduleSpecifier)
    else if (ts.isCallExpression(node)) {
      const callee = node.expression.getText()
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword || LOADERS.test(callee) || isGlob(callee)) {
        push(node.arguments[0])
      }
    } else if (ts.isNewExpression(node) && isImportMetaUrl(node.arguments?.[1])) push(node.arguments[0])
  })
  return found
}
