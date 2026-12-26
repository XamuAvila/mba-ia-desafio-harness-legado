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
