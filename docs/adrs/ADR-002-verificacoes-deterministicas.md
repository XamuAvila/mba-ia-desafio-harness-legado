# ADR-002: verificações determinísticas

Status: aceito

## Contexto

Cada invariante precisa ser conferida por máquina, apontando ID e arquivo, também quando o erro é escrito de outra
forma (import dinâmico, `require`, `import()` em posição de tipo, apelido de `process`).

## Decisão

Um comando (`npm run gates`, `scripts/gates.mjs`) roda tudo em paralelo, sem parar na primeira falha, e agrega
`<ID> <arquivo>`. Ferramenta que falha sem apontar arquivo (config quebrada) também reprova.

| Regra | Ferramenta |
|---|---|
| G1 | `tsc --noEmit` em `api/` e `web/` |
| G2 | Biome com o preset ultracite |
| G3 | Vitest (`--allowOnly=false`) |
| G4, G6, G7, G8 | plugin GritQL (`lint/grit/`) pelo texto do import e dependency-cruiser pelo caminho resolvido |
| G5 | plugin GritQL |
| G9 | dependency-cruiser com `tsPreCompilationDeps` (ciclo só de tipo conta) |
| G10 | knip, com as entradas declaradas (senão um `index.ts` órfão passaria como entrada) |
| R1 | plugin GritQL e dependency-cruiser |
| R2 | plugin GritQL |
| R3 | varredura de texto em `scripts/gates.mjs` |

Os arquivos de código vêm do `git ls-files` e são passados ao Biome um a um: o preset ultracite ignora `build/`,
`*.gen.*` e `*.generated.*`, e nenhum arquivo de `src/` pode ficar fora.

Formatter no estilo que o projeto já usava (aspas simples, sem ponto e vírgula, 120 colunas).

Regras do preset desligadas, todas porque o conserto mudaria comportamento ou brigaria com a convenção:

- `noAwaitInLoops`: a triagem é sequencial de propósito.
- `useUnicodeRegex`: a flag `u` mudaria o `Content-Disposition` de nomes com caracteres fora do plano básico.
- `useFilenamingConvention` não está desligada, só aceita PascalCase (componentes React).

## Regras próprias

- **R1** `@prisma/client` só em `api/src/repositories/`. Motivo: o worker criava o próprio `PrismaClient` lendo o
  ambiente, e as rotas de estatística e saúde consultavam o banco direto.
- **R2** host, porta e pasta fixa só em `config/`. Motivo: CORS, URL da API (três lugares) e `/tmp/balcao/uploads`
  impediam duas cópias de rodar juntas.
- **R3** sem comentário de supressão. Motivo: um `// @ts-nocheck` fazia um erro de tipo passar pelo G1, e a
  instrução antiga mandava usar `any` para "não travar a entrega".

## Verificando os verificadores

`kit-gates/` e `lint/violacoes/` plantam violações e conferem a saída. `npm run check` roda os dois, mais o eval de
duas cópias (`scripts/evals/`), a coleção Bruno e a caixa-preta.
