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
| G1 | `tsc --noEmit` em `api/` e `web/`, com `--skipLibCheck false` (o padrão do projeto pularia os `.d.ts` de `src/`) |
| G2 | Biome com o preset ultracite |
| G3 | Vitest (`--allowOnly=false`) |
| G4, G6, G7, G8 | plugin GritQL (`lint/grit/`) pelo texto do import e dependency-cruiser pelo caminho resolvido |
| G5 | árvore sintática do TypeScript (`scripts/analise.mjs`) |
| G9 | dependency-cruiser com `tsPreCompilationDeps` (ciclo só de tipo conta) |
| G10 | knip, com as entradas declaradas (senão um `index.ts` órfão passaria como entrada); `scripts/gates.mjs` para o que o knip não lê (CSS, imagem, qualquer outro arquivo de `src/`) e para o uso de cada dependência declarada |
| R1 | plugin GritQL e dependency-cruiser |
| R2 | plugin GritQL; porta passada por constante ou em objeto pela árvore sintática |
| R3 | varredura de texto em `scripts/gates.mjs`, inclusive `@public`, `@beta` e `@alias`, que calam o knip |

Os arquivos de código vêm do `git ls-files -z` (sem `-z`, nome com acento volta escapado e some) e são passados ao
Biome um a um: o preset ultracite ignora `build/`, `*.gen.*` e `*.generated.*`, e nenhum arquivo de `src/` pode ficar
fora. Em `src/` o `.gitignore` não vale, o `useIgnoreFile` do preset é desligado, um `biome.json` em subpasta reprova
(G2) e todo arquivo de código precisa aparecer no `tsc --listFiles` (G1): o `include` do tsconfig pula arquivo oculto,
`node_modules/` e o `.tsx` ao lado de um `.ts` de mesmo nome. JavaScript também é conferido (`--checkJs`).

A lista não depende de qual ferramenta termina primeiro: cada uma só conta os próprios achados e, quando duas acusam
o mesmo arquivo, o detalhe escolhido é sempre o mesmo (`scripts/evals/ordem-das-ferramentas.sh`).

**G5** não casa formas de texto: qualquer escrita nova de `process.env` escaparia de uma lista de padrões. Fora de
`config/`:

- o identificador `process` do Node só passa como `process.<nome>` diferente de `env` (`globalThis` e `global` só com
  `.nome`, `import.meta` só como `.url`, `.hot` e `.glob`);
- `node:process` e texto com o código que lê o ambiente (`process.env` numa string) são violação em qualquer posição;
  o texto `process` e o arquivo `.env` são violação quando vão parar num carregamento de módulo, numa chave
  (`process`) ou numa leitura de arquivo (`.env`), direto ou por variável do próprio arquivo;
- `require` só como chamada direta com o nome escrito; `createRequire`, `import()` calculado e os módulos `module`,
  `vm`, `repl` e `inspector` não entram;
- `eval`, `Function` e o `.constructor` que pode chegar ao `Function` rodam texto que a árvore não mostra.

Três nomes iguais aos globais passam: função, variável, parâmetro ou import chamado `process` ou `require` no próprio
arquivo (resolvido por escopo; `var`, `declare` e `import type` não contam, porque não escondem o global);
`this.constructor` em membro de instância de classe (em função solta ou estática continua acusado); e o segundo
argumento de `Error.captureStackTrace`. A mensagem do gate diz a construção acusada, e `lint/permitidos/` tem um
exemplo de cada mudança legítima, que precisa passar sem nenhuma linha.

O que se perde: o sublinhado do editor, já que a regra deixou de ser plugin do Biome. Continua fora do alcance o que
depende de rodar o código (`this` ou `arguments` soltos em script CommonJS, `child_process` imprimindo o ambiente),
o nome exportado por um arquivo e usado em outro como texto (`export const arquivo = '.env'`) e o código fora de
`src/`, porque a invariante é sobre `src/`.

**G10** fora do código: um arquivo vale quando é alcançado por `import`, `export ... from`, `require`,
`new URL(..., import.meta.url)`, `import.meta.glob`, `@import`, `url()` ou pelo `index.html`, a partir do código que o
knip considera em uso. Um `.d.ts` com `import` ou `export` segue a mesma regra; o global (ambiente) não. Recurso
carregado por caminho montado em disco é acusado: importe-o pelo nome.

**G10** nas dependências: o knip dá como usada toda dependência que é par (`peerDependencies`, mesmo opcional) de um
pacote em uso, e não cobra `optionalDependencies` nem `peerDependencies`. Por isso `scripts/gates.mjs` confere cada
nome declarado em qualquer seção de `api/` e `web/`, sem lista de exceções. Vale como uso: um arquivo da pasta o
importa; um script do `package.json` roda o binário dele (ou o carrega com `node --import`); é `@types/<x>` de um `<x>`
usado (`@types/node`, de um módulo do Node); ou um arquivo de configuração fora de `src/` o cita pelo nome. Por isso
`tsc` e `prisma`, que só os scripts do repositório rodavam, ganharam os scripts `typecheck` e `migrate`. Uso que não
escreve o nome do pacote (compilador escolhido pela extensão, como `sass`, ou `coverage.provider: 'v8'`) é acusado:
cite o pacote num script ou na configuração.

**R2** além do texto (`localhost`, `127.0.0.1`, `0.0.0.0`, `[::1]`, `/tmp/`) e da porta escrita no `listen`, a árvore
sintática pega a porta numa constante do arquivo ou no objeto de `listen({ port })`.

Formatter no estilo que o projeto já usava (aspas simples, sem ponto e vírgula, 120 colunas).

Nenhuma regra do preset está desligada. `useFilenamingConvention` só aceita também PascalCase (componentes React). O
preset traz exceções por nome de arquivo (`*.stories.*`, `*.d.ts`, `*.min.js`, `*.min.css`, testes); o `overrides`
do `biome.json` as anula em `api/` e `web/`.

## Regras próprias

- **R1** `@prisma/client` só em `api/src/repositories/`. Motivo: o worker criava o próprio `PrismaClient` lendo o
  ambiente, e as rotas de estatística e saúde consultavam o banco direto.
- **R2** host, porta e pasta fixa só em `config/`. Motivo: CORS, URL da API (três lugares) e `/tmp/balcao/uploads`
  impediam duas cópias de rodar juntas.
- **R3** sem comentário de supressão. Motivo: um `// @ts-nocheck` fazia um erro de tipo passar pelo G1, e a
  instrução antiga mandava usar `any` para "não travar a entrega".

## Verificando os verificadores

`kit-gates/` e `lint/violacoes/` plantam violações e conferem a saída; `lint/permitidos/`, mudanças legítimas que
têm que passar. `npm run check` roda os dois, mais o eval de
duas cópias (`scripts/evals/`), a coleção Bruno e a caixa-preta.
