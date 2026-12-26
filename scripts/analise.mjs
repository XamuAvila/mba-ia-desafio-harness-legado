// Análise da árvore sintática para o que casar padrão de texto não fecha.
import ts from 'typescript'

const PROCESS_MODULE = /^(node:)?process$/
const LOADERS = /(^|\.)(require|import|getBuiltinModule)$/
const GLOBALS = new Set(['globalThis', 'global', 'window', 'self'])
const META_OK = new Set(['url', 'hot', 'glob'])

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
      ts.isEnumMember(parent) ||
      ts.isJsxAttribute(parent) ||
      ts.isModuleDeclaration(parent))
  )
}

// `objeto.nome`, com o nome escrito no código.
const member = (node) =>
  ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node ? node.parent.name.text : null

// Carregar o módulo process (import, export ... from, require, import()) dá o mesmo objeto que o global.
function loadsProcess(node) {
  if (!(ts.isStringLiteralLike(node) && PROCESS_MODULE.test(node.text))) return false
  const { parent } = node
  if (ts.isCallExpression(parent)) {
    return parent.expression.kind === ts.SyntaxKind.ImportKeyword || LOADERS.test(parent.expression.getText())
  }
  return (
    node.text.startsWith('node:') ||
    ts.isImportDeclaration(parent) ||
    ts.isExportDeclaration(parent) ||
    ts.isExternalModuleReference(parent) ||
    ts.isLiteralTypeNode(parent)
  )
}

function readsEnv(node) {
  // import.meta: só .url, .hot e .glob; `?.`, apelido, espalhamento ou parênteses contam como leitura.
  if (ts.isMetaProperty(node)) return node.keywordToken === ts.SyntaxKind.ImportKeyword && !META_OK.has(member(node))
  // process: só `process.<nome>`, com nome diferente de env.
  const allowed = (ref) => member(ref) !== null && member(ref) !== 'env'
  if (ts.isPropertyAccessExpression(node)) {
    return GLOBALS.has(node.expression.getText()) && node.name.text === 'process' && !allowed(node)
  }
  if (ts.isElementAccessExpression(node)) {
    const { argumentExpression: key } = node
    return GLOBALS.has(node.expression.getText()) && ts.isStringLiteralLike(key) && key.text === 'process'
  }
  if (ts.isIdentifier(node)) {
    if (isOnlyName(node)) return false
    if (node.text === 'process') return !allowed(node)
    // globalThis guardado, passado adiante ou indexado esconde o process.
    const isGlobal = node.text === 'globalThis' || node.text === 'global'
    return isGlobal && member(node) === null && !ts.isTypeQueryNode(node.parent)
  }
  return loadsProcess(node)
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
  const push = (node) => node && ts.isStringLiteralLike(node) && found.push(node.text)
  walk(parse(file, text), (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) push(node.moduleSpecifier)
    else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword || LOADERS.test(node.expression.getText())) {
        push(node.arguments[0])
      }
    } else if (ts.isNewExpression(node) && isImportMetaUrl(node.arguments?.[1])) push(node.arguments[0])
  })
  return found
}
