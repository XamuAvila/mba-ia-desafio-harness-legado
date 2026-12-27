// Análise da árvore sintática para o que casar padrão de texto não fecha.
import ts from 'typescript'

const PROCESS_MODULE = /^(node:)?process$/
const LOADERS = /(^|\.)(require|import|getBuiltinModule)$/
const GLOBALS = new Set(['globalThis', 'global', 'window', 'self'])
const META_OK = new Set(['url', 'hot', 'glob'])
// Membros de process que entregam o ambiente, ou o próprio process de novo.
const PROCESS_DENIED = new Set(['env', 'report', 'mainModule', 'binding', 'getBuiltinModule', 'valueOf'])
// Módulos que carregam outro módulo ou rodam texto como código: a lista do que leem não é visível.
const HIDDEN_LOADER = /^(node:)?(module|vm|repl|inspector(\/promises)?)$/
// Rodam texto como código: nada do que leem aparece na árvore.
const CODE_BUILDERS = new Set(['eval', 'Function'])
const LOADER_MEMBERS = new Set(['require', 'process', ...CODE_BUILDERS])
// Por estes membros o module chega ao require, e um .constructor chega ao Function.
const MODULE_ESCAPES = new Set(['require', 'constructor', 'valueOf', 'parent', 'children', 'main'])
const BUILDER_ESCAPES = new Set(['constructor', 'call', 'apply', 'bind', '_load'])
const COMPARISONS = new Set([
  ts.SyntaxKind.InstanceOfKeyword,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
])
// Métodos de evento devolvem o próprio process: só valem soltos, sem ninguém usar o retorno.
const EMITTER = /^(on|once|off|addListener|removeListener|removeAllListeners|prepend(Once)?Listener|setMaxListeners)$/
// Texto com o código que lê o ambiente, como o de um `new Function('return process.env')`.
const PROCESS_CODE = new RegExp(
  `(?<![\\w/-])process\\s*(?:\\?\\.|\\.|\\[\\s*["'\`])\\s*(?:${[...PROCESS_DENIED].join('|')})\\b`,
)
// O arquivo .env, por qualquer caminho: importá-lo ou abri-lo é ler o ambiente.
const ENV_FILE = /^(\.{0,2}\/(.*\/)?)?\.env([.*?{][^/]*)?$/
const PROC_ENVIRON = /\/proc\/(self|thread-self|\d+)\/environ/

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
  if (PROC_ENVIRON.test(text)) return true
  if (text.startsWith('data:')) return isSpecifier(node)
  return HIDDEN_LOADER.test(text) && (text.startsWith('node:') || isSpecifier(node))
}

// require só passa como chamada direta com o nome escrito: apelido, .call, (0, require) e argumento calculado, não.
const isDirectRequire = (node) =>
  ts.isCallExpression(node.parent) && node.parent.expression === node && isLiteral(node.parent.arguments[0])

// `x: Function`, `instanceof Function`, `=== Function` e `Function.prototype` não rodam texto.
function isHarmlessBuilder(node) {
  const { parent } = node
  if (ts.isTypeReferenceNode(parent) || ts.isExpressionWithTypeArguments(parent)) return true
  if (ts.isBinaryExpression(parent)) return COMPARISONS.has(parent.operatorToken.kind)
  return member(node) === 'prototype'
}

// import() calculado esconde o módulo; o caminho relativo (`./paginas/${nome}`) só alcança arquivo do projeto.
function isHiddenImport(node) {
  if (!isImportCall(node)) return false
  const [path] = node.arguments
  return !(isLiteral(path) || (path && ts.isTemplateExpression(path) && /^\.{1,2}\//.test(path.head.text)))
}

// `[].constructor.constructor(texto)` é o Function: um .constructor só se compara ou se lê um dado dele.
function isBuilderEscape(node) {
  let use = node
  while (isWrapper(use.parent)) use = use.parent
  const { parent } = use
  if (ts.isBinaryExpression(parent)) return !COMPARISONS.has(parent.operatorToken.kind)
  if (ts.isPropertyAccessExpression(parent) && parent.expression === use) return BUILDER_ESCAPES.has(parent.name.text)
  return !ts.isTemplateSpan(parent)
}

const isConstructorAccess = (node) =>
  (ts.isPropertyAccessExpression(node) && node.name.text === 'constructor') ||
  (ts.isElementAccessExpression(node) && isLiteral(node.argumentExpression) && node.argumentExpression.text === 'constructor')

// `const { constructor: F } = () => 0` e `new Worker(texto, { eval: true })`.
function isHiddenProperty(node) {
  if (ts.isBindingElement(node)) return node.propertyName?.getText() === 'constructor'
  return (
    ts.isPropertyAssignment(node) &&
    node.name.getText() === 'eval' &&
    node.initializer.kind === ts.SyntaxKind.TrueKeyword
  )
}

// globalThis e module: o require, o eval e o Function também saem deles.
const isLoaderOwner = (node) => isGlobalObject(node) || (ts.isIdentifier(node) && node.text === 'module')

// `const m = module` e `module.constructor` entregam o require; `export const module = ...` não.
function isModuleEscape(node) {
  const { parent } = node
  if (ts.isVariableDeclaration(parent)) return parent.initializer === node
  if (ts.isElementAccessExpression(parent)) return parent.expression === node
  return MODULE_ESCAPES.has(member(node))
}

// `process.on(...).env`: o retorno do método é o próprio process.
function isChainedProcess(node) {
  const { parent } = node
  if (!EMITTER.test(member(node))) return false
  const call = parent.parent
  return !(ts.isCallExpression(call) && call.expression === parent && ts.isExpressionStatement(call.parent))
}

function readsIdentifier(node) {
  const { text } = node
  if (text === 'createRequire') return true
  // `import p = globalThis.process` é um apelido do process.
  if (text === 'process' && ts.isQualifiedName(node.parent) && ts.isImportEqualsDeclaration(node.parent.parent)) return true
  if (isOnlyName(node)) return false
  if (text === 'module') return isModuleEscape(node)
  if (text === 'require') return !isDirectRequire(node)
  if (CODE_BUILDERS.has(text)) return !isHarmlessBuilder(node)
  if (text === 'process') return !allowed(node) || isChainedProcess(node)
  if (text !== 'globalThis' && text !== 'global') return false
  // globalThis guardado, passado adiante ou indexado esconde o process.
  let chain = node
  while (GLOBALS.has(member(chain))) chain = chain.parent
  if (member(chain) === 'valueOf') return true
  return member(chain) === null && !ts.isTypeQueryNode(chain.parent)
}

// process só passa como `process.<nome>`, fora os nomes que entregam o ambiente.
const allowed = (node) => member(node) !== null && !PROCESS_DENIED.has(member(node))

function readsEnv(node) {
  if (isConstructorAccess(node) && isBuilderEscape(node)) return true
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
  return isHiddenImport(node) || isHiddenProperty(node)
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

// Linha de um listen() cuja porta vem de uma constante numérica do próprio arquivo, ou null. O número escrito direto
// é do plugin GritQL.
export function constantPort(file, text) {
  const source = parse(file, text)
  const numbers = new Set()
  const ports = []
  walk(source, (node) => {
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isNumericLiteral(node.initializer)) {
      numbers.add(node.name.getText())
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      if (node.expression.name.text === 'listen' && node.arguments[0]) ports.push(node.arguments[0])
    }
  })
  const fixed = ports.find((port) => ts.isIdentifier(port) && numbers.has(port.text))
  return fixed ? source.getLineAndCharacterOfPosition(fixed.getStart()).line + 1 : null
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
  const source = parse(file, text)
  found.push(...source.typeReferenceDirectives.map((directive) => directive.fileName))
  walk(source, (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) push(node.moduleSpecifier)
    else if (ts.isExternalModuleReference(node)) push(node.expression)
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) push(node.argument.literal)
    else if (ts.isCallExpression(node)) {
      const callee = node.expression.getText()
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword || LOADERS.test(callee) || isGlob(callee)) {
        push(node.arguments[0])
      }
    } else if (ts.isNewExpression(node) && isImportMetaUrl(node.arguments?.[1])) push(node.arguments[0])
  })
  return found
}

// Pacotes que uma configuração cita pelo nome. Do tsconfig, só os campos que nomeiam pacote; do resto, todo texto
// que não é nome de propriedade nem de módulo importado.
export function configNames(file, text) {
  if (/(^|\/)tsconfig[^/]*\.json$/.test(file)) {
    const { compilerOptions = {}, extends: base = [] } = ts.parseConfigFileTextToJson(file, text).config ?? {}
    const { types = [], plugins = [], jsxImportSource = [] } = compilerOptions
    return [types, base, jsxImportSource, plugins.map((p) => p.name)].flat().filter((n) => typeof n === 'string')
  }
  const found = []
  walk(parse(file, text), (node) => {
    if (ts.isStringLiteralLike(node) && !isOnlyName(node) && !isSpecifier(node)) found.push(node.text)
  })
  return found
}
