# Balcão

Central de chamados: API Express + Prisma (`api/`), worker de triagem (`api/src/jobs/triage-worker.ts`) e front
React + Vite (`web/`). A IA roda em modo fake, sem chave. Responda em português.

## Comandos (na raiz)

| Para | Comando |
|---|---|
| subir tudo desta cópia (repetível; reinicia os processos) | `npm run subir` |
| derrubar tudo desta cópia (`-- --volumes` apaga o banco) | `npm run derrubar` |
| rodar os gates (lista `<ID> <arquivo>`) | `npm run gates` |
| aplicar formato e correções seguras do lint | `npx biome check --write api web` |
| testes unitários da API, sem banco | `npm --prefix api test` |
| check completo (git limpo e Docker; alguns minutos) | `npm run check` |

A subida imprime os endereços, o banco e a pasta de anexos e grava tudo em `var/ambiente.env`.
Cada cópia (ex.: `git worktree add ../copia-b`) tem portas, banco, anexos e worker próprios: nunca fixe porta nem URL.

Caixa-preta, com o ambiente no ar, trocando `<API>` pelo valor de `API_URL` em `var/ambiente.env`:
`cd blackbox && npm ci && API_URL=<API> npm test`

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | admin@balcao.dev | Admin@123 |
| atendente | agente@balcao.dev | Agente@123 |
| cliente | cliente@balcao.dev | Cliente@123 |

## Regras de camada (os gates cobram)

- `api/src/http/`: só Express e serviços. Sem Prisma, sem `repositories/` (G4). Recebe os serviços por parâmetro.
- `api/src/services/`: sem `express`, `multer` nem `http/` (G6). Erro de negócio é `AppError` (`api/src/domain/errors.ts`).
- `api/src/repositories/`: único lugar com `@prisma/client` (R1).
- `api/src/integrations/`: único lugar com `openai` (G7).
- `api/src/main.ts`: composição (repositórios → serviços → app).
- Variável de ambiente, host, porta e pasta fixa: só em `api/src/config/` e `web/src/config/` (G5, R2). Fora delas,
  `process` só como `process.<nome>` (nunca `env`) e `import.meta` só como `.url`, `.hot` ou `.glob`.
- `web/` não importa nada de `api/`: o contrato está em `web/src/api/types.ts` (G8).
- Sem ciclo (G9), sem arquivo (CSS e imagem também), export ou dependência sem uso (G10), sem supressão (R3).

## Antes de terminar

A API HTTP não muda: rotas, corpos, status e códigos são o contrato da `blackbox/`.
Rode `npm run gates` (o pre-commit também roda) e a caixa-preta. Não desligue regra para passar.
Errou de um jeito que o harness não pegou? Corrija o harness e registre em `agent_docs/incidentes.md`.

## Detalhe

- Arquitetura e onde mudar o quê: `agent_docs/arquitetura.md`
- Ambiente, logs, banco, testes de integração, Bruno: `agent_docs/ambiente.md`
- Erros já cometidos e o que os impede: `agent_docs/incidentes.md`
- Decisões: `docs/adrs/`
