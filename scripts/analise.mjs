// Análise da árvore sintática para o que casar padrão de texto não fecha.
import ts from 'typescript'

const PROCESS_MODULE = /^(node:)?process$/
const LOADERS = /(^|\.)(require|import|getBuiltinModule)$/
const GLOBALS = new Set(['globalThis', 'global', 'window', 'self'])
const META_OK = new Set(['url', 'hot', 'glob'])
// Membros de process que entregam o ambiente, ou o próprio process de novo.
const PROCESS_DENIED = new Set(['env', 'report', 'mainModule', 'binding', 'getBuiltinModule'])
// Módulos que carregam outro módulo (module) ou rodam texto como código (vm): a lista do que leem não é visível.
const HIDDEN_LOADER = /^(node:)?(module|vm)$/
// Só o Node entrega estes, e eles carregam módulo por nome calculado.
const LOADER_APIS = new Set(['createRequire', '_load'])
// Rodam texto como código: nada do que leem aparece na árvore.
const CODE_BUILDERS = new Set(['eval', 'Function'])
const LOADER_MEMBERS = new Set(['require', 'process', ...CODE_BUILDERS])
// Texto com o código que lê o ambiente, como o de um `new Function('return process.env')`.
const PROCESS_CODE = new RegExp(
  `(?<![\\w/-])process\\s*(?:\\?\\.|\\.|\\[\\s*["'\`])\\s*(?:${[...PROCESS_DENIED].join('|')})\\b`,
)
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

const isLiteral = (node) => node !== undefined && ts.isStringLiteralLike(node)
const isImportCall = (node) => ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword

// O texto é o nome do módulo de um import, export ... from, require ou import().
function isSpecifier(node) {
  let { parent } = node
  while (isWrapper(parent)) parent = parent.parent
  if (ts.isCallExpression(parent)) return isImportCall(parent) || LOADERS.test(parent.expression.getText())
  return (
    ts.isImportDeclaration(parent) ||
    ts.isExportDeclaration(parent) ||
    ts.isExternalModuleReference(parent) ||
    ts.isLiteralTypeNode(parent)
  )
}

// O nome do módulo process vale em qualquer posição: quem recebe o texto pode carregá-lo de qualquer jeito.
function readsText(node) {
  const { text } = node
  if (PROCESS_MODULE.test(text) || PROCESS_CODE.test(text) || ENV_FILE.test(text)) return true
  return HIDDEN_LOADER.test(text) && (text.startsWith('node:') || isSpecifier(node))
}

// require só passa como chamada direta com o nome escrito: apelido, .call, (0, require) e argumento calculado, não.
const isDirectRequire = (node) =>
  ts.isCallExpression(node.parent) && node.parent.expression === node && isLiteral(node.parent.arguments[0])

// `x: Function`, `instanceof Function` e `Function.prototype` não rodam texto.
function isHarmlessBuilder(node) {
  const { parent } = node
  if (ts.isTypeReferenceNode(parent) || ts.isExpressionWithTypeArguments(parent)) return true
  if (ts.isBinaryExpression(parent)) {
    return parent.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword && parent.right === node
  }
  return member(node) === 'prototype'
}

// import() calculado esconde o módulo; o caminho relativo (`./paginas/${nome}`) só alcança arquivo do projeto.
function isHiddenImport(node) {
  if (!isImportCall(node)) return false
  const [path] = node.arguments
  return !(isLiteral(path) || (path && ts.isTemplateExpression(path) && /^\.{1,2}\//.test(path.head.text)))
}

// `(() => 0).constructor('return this')` é o mesmo que `Function('return this')`.
const isConstructorText = (node) =>
  (ts.isCallExpression(node) || ts.isNewExpression(node)) &&
  ts.isPropertyAccessExpression(node.expression) &&
  node.expression.name.text === 'constructor' &&
  (node.arguments ?? []).some((a) => isLiteral(a) || ts.isTemplateExpression(a))

// globalThis e module: o require, o eval e o Function também saem deles.
const isLoaderOwner = (node) => isGlobalObject(node) || (ts.isIdentifier(node) && node.text === 'module')

function readsIdentifier(node) {
  const { text } = node
  if (LOADER_APIS.has(text)) return true
  if (isOnlyName(node)) return false
  if (text === 'require') return !isDirectRequire(node)
  if (CODE_BUILDERS.has(text)) return !isHarmlessBuilder(node)
  if (text === 'process') return !allowed(node)
  if (text !== 'globalThis' && text !== 'global') return false
  // globalThis guardado, passado adiante ou indexado esconde o process.
  let chain = node
  while (GLOBALS.has(member(chain))) chain = chain.parent
  return member(chain) === null && !ts.isTypeQueryNode(chain.parent)
}

// process só passa como `process.<nome>`, fora os nomes que entregam o ambiente.
const allowed = (node) => member(node) !== null && !PROCESS_DENIED.has(member(node))

function readsEnv(node) {
  // import.meta: só .url, .hot e .glob; `?.`, apelido, espalhamento ou parênteses contam como leitura.
  if (ts.isMetaProperty(node)) return node.keywordToken === ts.SyntaxKind.ImportKeyword && !META_OK.has(member(node))
  if (ts.isPropertyAccessExpression(node)) {
    const { text } = node.name
    // _load e createRequire como propriedade caem no identificador.
    if (text === 'process') return isGlobalObject(node.expression) && !allowed(node)
    return LOADER_MEMBERS.has(text) && isLoaderOwner(node.expression)
  }
  if (ts.isElementAccessExpression(node)) {
    const { argumentExpression: key } = node
    return isLiteral(key) && LOADER_MEMBERS.has(key.text) && isLoaderOwner(node.expression)
  }
  if (ts.isIdentifier(node)) return readsIdentifier(node)
  if (ts.isStringLiteralLike(node)) return readsText(node)
  if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) return PROCESS_CODE.test(node.text)
  return isHiddenImport(node) || isConstructorText(node)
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
