// Regras de camada pelo caminho resolvido (os plugins GritQL olham só o texto do import).
const PRISMA = '(^|/)@prisma/client(/|$)|\\.prisma/client'
const EXPRESS = '(^|node_modules/)(@types/)?(express|multer)(-serve-static-core)?(/|$)'

const rule = (name, from, to) => ({ name, severity: 'error', from, to })

module.exports = {
  forbidden: [
    rule('G4', { path: '^api/src/http/' }, { path: `^api/src/repositories/|${PRISMA}` }),
    rule('G6', { path: '^api/src/services/' }, { path: `^api/src/http/|${EXPRESS}` }),
    rule('G7', { pathNot: '^api/src/integrations/' }, { path: '(^|node_modules/)openai(/|$)' }),
    rule('G8', { path: '^web/' }, { path: '^api/' }),
    rule('G9', {}, { circular: true }),
    rule('R1', { path: '^api/src/', pathNot: '^api/src/repositories/' }, { path: PRISMA }),
  ],
  options: {
    // Conta também os imports só de tipo, que somem na compilação.
    tsPreCompilationDeps: true,
    doNotFollow: { path: 'node_modules' },
  },
}
