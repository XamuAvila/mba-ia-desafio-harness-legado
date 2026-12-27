# Balcão

Central de chamados. Clientes abrem chamados, uma IA faz a triagem (categoria e prioridade) em segundo plano,
atendentes assumem, respondem e resolvem, e o admin acompanha as estatísticas.

- `api/`: API em Express + Prisma e o worker de triagem.
- `web/`: front em React + Vite.
- `blackbox/`: testes caixa-preta da API.

## Como rodar

Pré-requisitos: Linux ou macOS, Git, Node.js 22 ou superior e Docker com `docker compose`.

A partir de um clone limpo, um comando instala as dependências, sobe o Postgres, aplica as migrations, carrega a
seed, inicia API, worker e front e ativa o hook de pre-commit:

```bash
npm run subir
```

Ao final ele informa:

```
Front:   http://localhost:5173
API:     http://localhost:4000
Banco:   postgresql://balcao:balcao@127.0.0.1:5432/balcao
Anexos:  <pasta do clone>/var/uploads
```

As portas mudam se já estiverem ocupadas; os valores desta cópia ficam em `var/ambiente.env`. Rodar de novo reinicia
os processos sem duplicar a seed.

Derrubar tudo que a subida desta cópia iniciou (o banco é mantido; com `-- --volumes`, é apagado):

```bash
npm run derrubar
```

Gates (todas as verificações; termina com uma linha `<ID> <arquivo>` por violação):

```bash
npm run gates
```

Check completo, com o git limpo: gates, violações plantadas, duas cópias no ar, coleção Bruno e caixa-preta:

```bash
npm run check
```

Duas cópias ao mesmo tempo: `git worktree add ../copia-b`, depois `npm run subir` dentro dela.

Coleção Bruno contra a cópia no ar. A porta muda por cópia: passe sempre o `API_URL` dela, senão a coleção usa o
padrão `localhost:4000` de `bruno/environments/local.bru`:

```bash
cd bruno && npx -y @usebruno/cli@4.4.0 run --env local --env-var "baseUrl=$(sed -n 's/^API_URL=//p' ../var/ambiente.env)"
```

No Bruno MCP (`.mcp.json`), o mesmo vai no argumento `variables: {"baseUrl": "<API_URL>"}`.

A IA roda em modo fake, sem chave. Para a OpenAI: `AI_MODE=openai OPENAI_API_KEY=... npm run subir`.

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Gates

| ID | Regra | Ferramenta |
|---|---|---|
| G1 | zero erro de tipo em `api/` e `web/`, inclusive nos `.d.ts` | tsc |
| G2 | lint sem erro nem warning (inclui sem uso e `any`) | Biome + ultracite |
| G3 | testes unitários da API passam | Vitest |
| G4 | `http/` não importa `@prisma/client` nem `repositories/` | GritQL + dependency-cruiser |
| G5 | ambiente só se lê em `config/`: fora dela, o `process` do Node só como `process.<nome>` (nunca `env`), `import.meta` só `.url`, `.hot`, `.glob`, e nada de carregar módulo por nome escondido nem rodar texto como código | árvore sintática do TypeScript (`scripts/analise.mjs`) |
| G6 | `services/` não importa `express`, `multer` nem `http/` | GritQL + dependency-cruiser |
| G7 | `openai` só em `integrations/` | GritQL + dependency-cruiser |
| G8 | `web/` não importa nada de `api/` | GritQL + dependency-cruiser |
| G9 | sem import circular | dependency-cruiser (e Biome) |
| G10 | sem arquivo (inclusive estilo e imagem em `src/`), export ou dependência sem uso | knip + `scripts/gates.mjs` |
| R1 | `@prisma/client` só em `repositories/` | GritQL + dependency-cruiser |
| R2 | host, porta e pasta fixa só em `config/` | GritQL + `scripts/analise.mjs` (porta em constante ou objeto) |
| R3 | sem comentário de supressão (`@ts-nocheck`, `biome-ignore`, `@public` etc.) | `scripts/gates.mjs` |

Motivo das regras próprias em [ADR-002](docs/adrs/ADR-002-verificacoes-deterministicas.md). O pre-commit
(`.githooks/pre-commit`) roda todos os gates.

### Exemplos de violação das regras próprias

Todos de uma vez (planta, roda os gates, confere e desfaz; exige git limpo). No fim, planta também as mudanças
legítimas de `lint/permitidos/`, que têm que passar:

```bash
bash scripts/exemplos.sh        # todos os de lint/violacoes/
bash scripts/exemplos.sh R1     # só os de uma regra
```

Ou à mão; em cada caso `npm run gates` falha com a linha indicada:

```bash
# R1 api/src/services/consulta-direta.ts
cp lint/violacoes/R1-prisma-em-servico/arquivos/api/src/services/consulta-direta.ts.modelo api/src/services/consulta-direta.ts
npm run gates; rm api/src/services/consulta-direta.ts

# R2 web/src/link-anexo.ts
cp lint/violacoes/R2-url-fixa-no-front/arquivos/web/src/link-anexo.ts.modelo web/src/link-anexo.ts
npm run gates; rm web/src/link-anexo.ts

# R3 api/src/services/total-semanal.ts
cp lint/violacoes/R3-ts-nocheck/arquivos/api/src/services/total-semanal.ts.modelo api/src/services/total-semanal.ts
npm run gates; rm api/src/services/total-semanal.ts
```

## Decisões

**Isolamento das cópias.** Cada cópia tem o próprio projeto do Compose (Postgres e volume), portas livres escolhidas
na subida, pasta de anexos em `var/`, processos próprios e CORS e URL da API configurados por cópia. Detalhe em
[ADR-003](docs/adrs/ADR-003-isolamento-por-copia.md).

**Violações que já existiam.** Foram corrigidas no código, sem supressão nem exclusão de arquivo:

- rotas recebem serviços prontos; a composição fica em `api/src/main.ts`, e estatística, saúde e sugestão saíram das
  rotas (G4, G7);
- erros de negócio viraram `AppError` no domínio, e o serviço de anexos deixou de receber o `Request` (G6);
- leitura de ambiente concentrada em `config/`, na API e no front (G5);
- o front passou a declarar os tipos do contrato (G8);
- o ciclo entre chamados e notificação foi desfeito (G9);
- saíram o utilitário de SLA, funções sem uso, `lodash` e `axios` (G10);
- `any`, formato e demais itens de lint ajustados (G2).

A API HTTP não mudou: a suíte caixa-preta do repositório base passa sem alteração. Estrutura em
[ADR-001](docs/adrs/ADR-001-estrutura-de-pastas.md).

**Documentação para agentes.** O `CLAUDE.md` antigo descrevia pastas e comandos que não existem e pedia `any` e
`kill -9`. Ele agora só aponta para o [AGENTS.md](AGENTS.md), um índice curto; o detalhe está em `agent_docs/`.

## Registro de incidentes

[agent_docs/incidentes.md](agent_docs/incidentes.md)
