// Análise da árvore sintática para o que casar padrão de texto não fecha.
import ts from 'typescript'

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
// Quem recebe um nome e devolve o módulo: só aqui (e como chave) o texto solto `process` é o módulo.
const LOADER_CALLEE = /^(require|import|_?load|binding|getBuiltinModule|(import|require)(Actual|Mock))$/
const REFLECTION = /^(Reflect\.\w+|Object\.getOwnPropertyDescriptor)$/
// Métodos que só comparam o texto recebido, sem abrir arquivo.
const COMPARES = /^(includes|endsWith|startsWith|indexOf|lastIndexOf|localeCompare|has|toBe|toEqual|toStrictEqual|toContain|toMatch)$/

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
  ts.isParenthesizedExpression(node) ||
  ts.isAsExpression(node) ||
  ts.isSatisfiesExpression(node) ||
  ts.isNonNullExpression(node)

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
    (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent))
  )
}

const bindingNames = (name) =>
  ts.isIdentifier(name) ? [name.text] : name.elements.flatMap((e) => (ts.isOmittedExpression(e) ? [] : bindingNames(e.name)))

// `declare`, inclusive em volta: some na compilação e não cria nada que esconda o global.
function isAmbient(node) {
  for (let item = node; item && !ts.isSourceFile(item); item = item.parent) {
    if (ts.canHaveModifiers(item) && ts.getModifiers(item)?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) return true
  }
  return false
}

function importDeclares(clause, name) {
  if (!clause || clause.isTypeOnly) return false
  if (clause.name?.text === name) return true
  const bindings = clause.namedBindings
  if (!bindings) return false
  if (ts.isNamespaceImport(bindings)) return bindings.name.text === name
  return bindings.elements.some((e) => !e.isTypeOnly && e.name.text === name)
}

// `var` fica de fora: num script CommonJS, `var require` continua sendo o require de verdade.
const isBlockScoped = (list) => (list.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) !== 0
const listDeclares = (list, name) => list.declarations.some((d) => bindingNames(d.name).includes(name))

function statementDeclares(statement, name) {
  if (isAmbient(statement)) return false
  if (ts.isVariableStatement(statement)) {
    return isBlockScoped(statement.declarationList) && listDeclares(statement.declarationList, name)
  }
  if (ts.isFunctionDeclaration(statement)) return statement.body !== undefined && statement.name?.text === name
  if (ts.isClassDeclaration(statement)) return statement.name?.text === name
  return ts.isImportDeclaration(statement) && importDeclares(statement.importClause, name)
}

function scopeDeclares(scope, name) {
  if (ts.isFunctionLike(scope)) {
    if (ts.isFunctionExpression(scope) && scope.name?.text === name) return true
    return scope.parameters.some((p) => bindingNames(p.name).includes(name))
  }
  if (ts.isSourceFile(scope) || ts.isBlock(scope) || ts.isModuleBlock(scope)) {
    return scope.statements.some((s) => statementDeclares(s, name))
  }
  if (ts.isCaseBlock(scope)) return scope.clauses.some((c) => c.statements.some((s) => statementDeclares(s, name)))
  if (ts.isForStatement(scope) || ts.isForOfStatement(scope) || ts.isForInStatement(scope)) {
    const list = scope.initializer
    return Boolean(list && ts.isVariableDeclarationList(list) && isBlockScoped(list) && listDeclares(list, name))
  }
  if (ts.isCatchClause(scope)) {
    return Boolean(scope.variableDeclaration) && bindingNames(scope.variableDeclaration.name).includes(name)
  }
  return ts.isClassExpression(scope) && scope.name?.text === name
}

// O nome foi declarado no próprio arquivo, num escopo que alcança este ponto: não é o global.
function isLocal(node, name = node.text) {
  if (node.getSourceFile().isDeclarationFile) return false
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (scopeDeclares(scope, name)) return true
  }
  return false
}

// Onde o valor vai parar quando o pai só o repassa: operador, lista, objeto, template, propriedade lida.
function isPassedOn(node, parent) {
  if (isWrapper(parent) || ts.isAwaitExpression(parent) || ts.isSpreadElement(parent)) return true
  if (ts.isArrayLiteralExpression(parent) || ts.isObjectLiteralExpression(parent)) return true
  if (ts.isSpreadAssignment(parent) || ts.isShorthandPropertyAssignment(parent)) return true
  if (ts.isTemplateSpan(parent) || ts.isTemplateExpression(parent)) return true
  if (ts.isPropertyAssignment(parent)) return parent.initializer === node
  if (ts.isConditionalExpression(parent)) return parent.condition !== node
  if (ts.isBinaryExpression(parent)) {
    const { kind } = parent.operatorToken
    return !COMPARISONS.has(kind) && kind !== ts.SyntaxKind.EqualsToken
  }
  return (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === node
}

// Nomes em que o valor é guardado, para seguir os usos deles no arquivo.
function storedIn(value) {
  const { parent } = value
  const declares = ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isBindingElement(parent)
  if (declares && parent.initializer === value) return bindingNames(parent.name)
  if (ts.isForOfStatement(parent) && parent.expression === value && ts.isVariableDeclarationList(parent.initializer)) {
    return parent.initializer.declarations.flatMap((d) => bindingNames(d.name))
  }
  if (ts.isPropertyDeclaration(parent)) return [parent.name.getText()]
  if (ts.isBinaryExpression(parent) && parent.right === value) {
    const { left } = parent
    if (ts.isIdentifier(left)) return [left.text]
    return ts.isPropertyAccessExpression(left) ? [left.name.text] : []
  }
  if (!(ts.isReturnStatement(parent) || (ts.isArrowFunction(parent) && parent.body === value))) return []
  // Devolvido por uma função do arquivo: segue o nome dela.
  const owner = ts.findAncestor(parent, ts.isFunctionLike)
  const named = owner?.name ?? (owner && ts.isVariableDeclaration(owner.parent) ? owner.parent.name : undefined)
  return named ? [named.getText()] : []
}

// Usos de um nome: o identificador solto ou a propriedade, fora declarações e tipos.
function uses(source, name) {
  const found = []
  walk(source, (node) => {
    if (!ts.isIdentifier(node) || node.text !== name || ts.isPartOfTypeNode(node)) return
    const { parent } = node
    if (ts.isPropertyAccessExpression(parent) && parent.name === node) found.push(parent)
    else if (parent.name !== node || ts.isShorthandPropertyAssignment(parent)) found.push(node)
  })
  return found
}

// Segue o texto até o uso dele no arquivo; `sink` diz se aquele uso carrega módulo, lê propriedade ou abre arquivo.
function flows(start, sink, seen = new Set()) {
  let value = start
  for (;;) {
    const { parent } = value
    const called = ts.isCallExpression(parent) || ts.isNewExpression(parent)
    if (ts.isElementAccessExpression(parent) && parent.argumentExpression === value) return sink.key
    if (ts.isComputedPropertyName(parent)) return ts.isBindingElement(parent.parent) && sink.key
    // new Set e new Map só guardam o valor.
    if (ts.isNewExpression(parent) && /^(Set|Map)$/.test(parent.expression.getText())) value = parent
    else if (called && parent.arguments?.includes(value)) return sink.call(parent)
    else if (
      ts.isPropertyAccessExpression(parent) &&
      parent.expression === value &&
      ts.isCallExpression(parent.parent) &&
      parent.parent.expression === parent
    ) {
      return sink.receiver(parent.name.text)
    } else if (isPassedOn(value, parent)) value = parent
    else break
  }
  return storedIn(value).some((name) => {
    if (seen.has(name)) return false
    seen.add(name)
    return uses(value.getSourceFile(), name).some((use) => {
      // Função que devolve o texto: interessa o resultado da chamada.
      const call = ts.isCallExpression(use.parent) && use.parent.expression === use
      return flows(call ? use.parent : use, sink, seen)
    })
  })
}

function calleeName({ expression }) {
  if (expression.kind === ts.SyntaxKind.ImportKeyword) return 'import'
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text
  return ts.isIdentifier(expression) ? expression.text : ''
}

const MODULE_SINK = {
  key: true,
  call: (call) => LOADER_CALLEE.test(calleeName(call)) || REFLECTION.test(call.expression.getText()),
  receiver: () => false,
}
// Qualquer chamada que receba `.env` pode abrir o arquivo, fora as que só comparam.
const FILE_SINK = {
  key: false,
  call: ({ expression }) => !(ts.isPropertyAccessExpression(expression) && COMPARES.test(expression.name.text)),
  receiver: (name) => !COMPARES.test(name),
}

// `node:process` é o módulo em qualquer posição. `process` sozinho e `.env` também são palavras do domínio: só
// contam quando vão parar num carregamento de módulo, numa chave ou numa leitura de arquivo.
function textReason(node) {
  const { text } = node
  if (PROCESS_CODE.test(text)) return 'texto com código que lê process.env'
  if (PROC_ENVIRON.test(text)) return 'texto com o caminho /proc/*/environ'
  if (text === 'node:process') return "nome do módulo 'node:process'"
  if (text === 'process' && (isSpecifier(node) || flows(node, MODULE_SINK))) {
    return "texto 'process' usado para carregar o módulo ou como chave"
  }
  if (ENV_FILE.test(text) && (isSpecifier(node) || flows(node, FILE_SINK))) return `arquivo '${text}' importado ou lido`
  if (text.startsWith('data:')) return isSpecifier(node) ? 'módulo em URL data:' : null
  const loader = HIDDEN_LOADER.test(text) && (text.startsWith('node:') || isSpecifier(node))
  return loader ? `módulo '${text}' carrega ou roda código escondido` : null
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

// `this` de um membro de instância é um objeto da classe, e o .constructor dele é a própria classe. Em função solta
// ou membro estático o `this` pode ser uma função, e o .constructor dela é o Function.
function isInstanceThis(node) {
  if (isWrapper(node)) return isInstanceThis(node.expression)
  if (node.kind !== ts.SyntaxKind.ThisKeyword) return false
  const owner = ts.findAncestor(
    node.parent,
    (n) => (ts.isFunctionLike(n) && !ts.isArrowFunction(n)) || ts.isPropertyDeclaration(n) || ts.isClassStaticBlockDeclaration(n),
  )
  if (!owner || ts.isClassStaticBlockDeclaration(owner) || !ts.isClassLike(owner.parent)) return false
  return !ts.getModifiers(owner)?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword)
}

// Error.captureStackTrace(this, this.constructor) só corta a pilha: não chama nem devolve o que recebe.
const isStackTraceArgument = (node) =>
  ts.isCallExpression(node.parent) &&
  node.parent.expression.getText() === 'Error.captureStackTrace' &&
  node.parent.arguments.includes(node) &&
  !isLocal(node, 'Error')

// `[].constructor.constructor(texto)` é o Function: um .constructor só se compara ou se lê um dado dele.
function isBuilderEscape(node) {
  let use = node
  while (isWrapper(use.parent)) use = use.parent
  const { parent } = use
  if (isStackTraceArgument(use)) return false
  if (ts.isBinaryExpression(parent)) return !COMPARISONS.has(parent.operatorToken.kind)
  if (ts.isPropertyAccessExpression(parent) && parent.expression === use) return BUILDER_ESCAPES.has(parent.name.text)
  if (isInstanceThis(node.expression)) {
    // A classe pode ser guardada, passada adiante ou instanciada; chamada ou indexada por nome calculado, não.
    if (ts.isElementAccessExpression(parent) && parent.expression === use) {
      return !isLiteral(parent.argumentExpression) || BUILDER_ESCAPES.has(parent.argumentExpression.text)
    }
    return ts.isCallExpression(parent) && parent.expression === use
  }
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

// Nome de fora que um import ou export relativo renomeia: não é o global.
function isRenamedSource(node) {
  const { parent } = node
  if (!(ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent))) return false
  if (parent.propertyName !== node && !ts.isExportSpecifier(parent)) return false
  const from = ts.findAncestor(parent, (n) => ts.isImportDeclaration(n) || ts.isExportDeclaration(n)).moduleSpecifier
  return Boolean(from) && from.text.startsWith('.')
}

// `process.env`, `process['env']` ou o process usado como valor.
function processReason(node) {
  const { parent } = node
  const key = ts.isElementAccessExpression(parent) && parent.expression === node ? parent.argumentExpression : undefined
  const name = member(node) ?? (isLiteral(key) ? key.text : null)
  return name ? `process.${name} fora de config/` : 'process usado como valor'
}

function identifierReason(node) {
  const { text } = node
  if (text === 'createRequire') return 'createRequire monta um require escondido'
  // `import p = globalThis.process` é um apelido do process.
  if (text === 'process' && ts.isQualifiedName(node.parent) && ts.isImportEqualsDeclaration(node.parent.parent)) {
    return 'apelido de process com import ='
  }
  if (isOnlyName(node) || isRenamedSource(node)) return null
  // Função, variável ou parâmetro do arquivo com o mesmo nome do global.
  if ((text === 'process' || text === 'require') && isLocal(node)) return null
  if (text === 'module') return isModuleEscape(node) ? 'module entregue como valor, por onde se chega ao require' : null
  if (text === 'require') return isDirectRequire(node) ? null : 'require fora da chamada direta com nome fixo'
  if (CODE_BUILDERS.has(text)) return isHarmlessBuilder(node) ? null : `${text} roda texto como código`
  if (text === 'process') return !allowed(node) || isChainedProcess(node) ? processReason(node) : null
  if (text !== 'globalThis' && text !== 'global') return null
  // globalThis guardado, passado adiante ou indexado esconde o process.
  let chain = node
  while (GLOBALS.has(member(chain))) chain = chain.parent
  const hidden = member(chain) === 'valueOf' || (member(chain) === null && !ts.isTypeQueryNode(chain.parent))
  return hidden ? `${text} guardado, passado adiante ou indexado` : null
}

// process só passa como `process.<nome>`, fora os nomes que entregam o ambiente.
const allowed = (node) => member(node) !== null && !PROCESS_DENIED.has(member(node))

// O que no nó lê o ambiente ou o esconde, em palavras, ou null.
function envReason(node) {
  if (isConstructorAccess(node) && isBuilderEscape(node)) return '.constructor que pode chegar ao Function'
  // import.meta: só .url, .hot e .glob; `?.`, apelido, espalhamento ou parênteses contam como leitura.
  if (ts.isMetaProperty(node)) {
    const read = node.keywordToken === ts.SyntaxKind.ImportKeyword && !META_OK.has(member(node))
    return read ? 'import.meta fora de .url, .hot e .glob' : null
  }
  if (ts.isPropertyAccessExpression(node)) {
    const { text } = node.name
    // _load e createRequire como propriedade caem no identificador.
    if (text === 'process') return isGlobalObject(node.expression) && !allowed(node) ? `${node.getText()} usado` : null
    return LOADER_MEMBERS.has(text) && isLoaderOwner(node.expression) ? `${node.getText()} usado` : null
  }
  if (ts.isElementAccessExpression(node)) {
    const { argumentExpression: key } = node
    return isLiteral(key) && LOADER_MEMBERS.has(key.text) && isLoaderOwner(node.expression)
      ? `${node.getText()} usado`
      : null
  }
  if (ts.isIdentifier(node)) return identifierReason(node)
  if (ts.isStringLiteralLike(node)) return textReason(node)
  if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
    return PROCESS_CODE.test(node.text) ? 'texto com código que lê process.env' : null
  }
  if (isHiddenImport(node)) return 'import() com nome calculado'
  return isHiddenProperty(node) ? 'constructor desestruturado ou eval: true' : null
}

// Primeira leitura do ambiente: a linha e a construção que acusou, ou null.
export function envRead(file, text) {
  const source = parse(file, text)
  let found = null
  walk(source, (node) => {
    if (found !== null) return
    const reason = envReason(node)
    if (reason) found = { line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, reason }
  })
  return found
}

// `listen({ port: 4000 })`: a porta dentro do objeto de opções.
function portOption(node) {
  const option = node.properties.find((p) => p.name?.getText() === 'port')
  if (!option) return undefined
  return ts.isShorthandPropertyAssignment(option) ? option.name : option.initializer
}

// Linha de um listen() com porta fixa que o plugin GritQL não vê (constante numérica do próprio arquivo ou objeto de
// opções), ou null. O número escrito direto no argumento é do plugin.
export function constantPort(file, text) {
  const source = parse(file, text)
  const numbers = new Set()
  const ports = []
  walk(source, (node) => {
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isNumericLiteral(node.initializer)) {
      numbers.add(node.name.getText())
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const [first] = node.arguments
      if (node.expression.name.text !== 'listen' || !first) return
      if (!ts.isObjectLiteralExpression(first)) ports.push({ port: first })
      else if (portOption(first)) ports.push({ port: portOption(first), inObject: true })
    }
  })
  const fixed = ports.find(
    ({ port, inObject }) => (inObject && ts.isNumericLiteral(port)) || (ts.isIdentifier(port) && numbers.has(port.text)),
  )
  return fixed ? source.getLineAndCharacterOfPosition(fixed.port.getStart()).line + 1 : null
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
