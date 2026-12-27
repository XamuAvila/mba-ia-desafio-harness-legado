# Registro de incidentes

Erros que o agente cometeu neste repositório e o que mudou no harness para não repetir. Cada hash mostra a mudança
(`git show --stat <hash>`).

## 1. A caixa-preta passou testando o alvo errado

O `scripts/check.sh` lia `var/ambiente.env` por caminho relativo depois de entrar em `bruno/` e `blackbox/`. A URL
vinha vazia: o Bruno falhou nas 7 requisições, mas a caixa-preta passou, porque sem `API_URL` ela usa
`localhost:4000`, que pode ser a API de outra cópia.

Harness: caminho absoluto e falha explícita quando a URL vem vazia. Commit `ea8a24c`.

## 2. Os gates deixavam passar violações escritas de outra forma

A primeira versão barrava todos os exemplos do kit, mas não `let p = process`, `require('process')`,
`export * from '../../../api'`, um `src/index.ts` órfão (entrada padrão do knip), uma promise rejeitada solta em
teste nem um `// @ts-nocheck` escondendo erro de tipo. Achado plantando variações à mão.

Harness: regras G3, G5, G8 e G10 ampliadas, regra R3 nova e um exemplo versionado para cada forma. Commits
`e64ec40`, `c119c83`, `13890fc`, `1cf604f` e `13c43cd`.

## 3. O preset de lint reescreveu o estilo do projeto

Com o ultracite sem ajuste, a primeira correção automática reescreveu arquivos em aspas duplas, ponto e vírgula e
80 colunas, o contrário da convenção do código.

Harness: formatter fixado no estilo do projeto em `biome.json`. Commit `afd0438`.

## 4. O comando de correção documentado mexia em arquivos que ninguém confere

O `npx biome check --write api web` do `AGENTS.md` reordenava os `package.json` e reformatava o `index.html`, porque
o preset inclui `**` e o Biome soma essa lista à do projeto. A primeira tentativa de conserto (`09bb004`) não
funcionou e ainda commitou os arquivos reformatados: o agente usou `commit -a` sem ler o `git status`.

Harness: JSON e HTML excluídos por negação no `biome.json` e arquivos restaurados. Commit `4a4c957`.

## 5. A regra de ambiente era uma lista de formas de texto

O G5 era um padrão GritQL com as escritas que o agente lembrou. `(process).env`, `Reflect.get(process, 'env')`,
`{ env } = process` como padrão de parâmetro, `proc = process`, `globalThis['process'].env` e `import.meta?.env`
passavam sem linha G5. Achado por uma revisão independente.

Harness: G5 pela árvore sintática, proibindo a referência ao global em vez de listar formas. Commit `59f98bb`.

## 6. Arquivos que nenhuma ferramenta olhava

O agente deu o "nenhum arquivo fora das verificações" por atendido lendo só a própria configuração. Um `.css` sem
import passava (o knip não lê CSS); o preset ultracite desligava regras em `*.stories.*`, `*.d.ts`, `*.min.js`,
`*.min.css` e testes; e o `skipLibCheck` pulava os `.d.ts` de `src/` no G1.

Harness: alcance de arquivo não-código no G10, `overrides` no `biome.json` que anula os do preset e
`--skipLibCheck false` no G1, cada um com exemplo em `lint/violacoes/`. Commits `980b993`, `4ef6a53` e `588da6a`.

Uma segunda rodada de sondagem achou mais: nome com acento sumia de todos os gates (`git ls-files` sem `-z`),
`.gitignore` ou `biome.json` em subpasta escondia código, o `tsc` pulava arquivo oculto e JavaScript, `@public`
calava o knip e o G5 ainda tinha escritas que passavam. Commit `aebcd2b`.

## 7. A lista final mudava com a ordem das ferramentas

O aviso de "Biome falhou sem apontar arquivo" comparava o total de violações de todas as ferramentas. Quando o
dependency-cruiser terminava antes e já tinha acusado a mesma linha, saía um `G2 biome.json` falso.

Harness: cada ferramenta conta os próprios achados, e um eval atrasa uma e outra e compara as saídas. Commit
`a7fe90e`.

## 8. Regra desligada para passar

O agente desligou `noAwaitInLoops` e `useUnicodeRegex` porque o conserto óbvio mudaria comportamento, contrariando
o "não desligue regra para passar" do `AGENTS.md`. Havia conserto sem mudar comportamento.

Harness: as duas religadas e o código corrigido. Commit `b8e7480`.

## 9. Carregar o `process` sem escrever `require('process')`

O G5 só reconhecia o módulo quando quem o carregava se chamava `require` ou `import`. `const carregar = require`,
`(0, require)('process')`, `require.call`, `createRequire`, `require(variavel)` e `new Function('return process.env')`
passavam. Achado por uma segunda revisão independente.

Harness: o nome do módulo vale em qualquer posição, `require` só como chamada direta com texto fixo, e `createRequire`,
`eval`, `Function`, `import()` calculado e os módulos `module` e `vm` são acusados. Commit `8634acf`.

Uma sondagem em seguida achou o mesmo erro por outros caminhos: método que devolve o próprio `process`, `module`
apelidado, `[].constructor.constructor`, módulo em URL `data:` e `readFileSync('.env')`. Commit `170941d`.

## 10. Dependência opcional e par sem uso passavam

O G10 confiava no knip, que não cobra `optionalDependencies` nem `peerDependencies`: uma dependência sem import em
qualquer das duas seções saía com os gates verdes. Achado pela mesma revisão.

Harness: `scripts/gates.mjs` cobra o import das duas seções, e o `scripts/exemplos.sh` planta em qualquer seção.
Commit `e3fe48d`.

## 11. Endereço fixo que o R2 não via

`http://LOCALHOST:4000` e `listen(PORTA)`, com a porta numa constante, passavam. Commit `b644f0d`.

## 12. Dependência sem uso passava por ser par de outra

O G10 ainda confiava no knip para `dependencies` e `devDependencies`, e ele dá como usada toda dependência que é par
(`peerDependencies`, mesmo opcional) de um pacote em uso: `sass`, `terser` e `less` no `web/`, `ws`, `undici`, `jsdom`,
`happy-dom` e `@vitest/ui` na `api/` saíam com os gates verdes, sem nenhum import. A correção da entrada 10 fechou só as
duas seções do exemplo que reprovou. Achado por uma terceira revisão independente.

Harness: `scripts/gates.mjs` confere o uso de toda dependência declarada, em qualquer seção, sem lista de exceções.
Commit `2c9395e`.

## 13. O G5 barrava trabalho legítimo

As ampliações das entradas 2 e 9 acusavam qualquer `.constructor`, `process`, `require` e `.env`:
`Error.captureStackTrace(this, this.constructor)`, uma função `process`, um `const process = vi.fn()` num teste, o tipo
`'intake' | 'process' | 'done'`, uma função `require` e o texto `'.env'`. Como supressão é proibida (R3) e o hook roda
os gates, o código certo não entrava, e a mensagem não dizia a causa. Os exemplos versionados só provavam o que tinha
que falhar.

Harness: nomes resolvidos por escopo, texto acusado só onde carrega módulo ou abre arquivo, mensagem com a construção
e `lint/permitidos/`, que o `scripts/exemplos.sh` exige passar. Commit `1448083`.

## 14. `[::1]` e porta em objeto passavam pelo R2

`http://[::1]:4000` e `listen({ port: 4000 })` não eram acusados. Commit `cb4c134`.
