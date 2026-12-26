# ADR-001: estrutura de pastas e camadas

Status: aceito

## Contexto

O enunciado fixa `api/src/{config,domain,http,services,repositories,integrations}/`, `api/src/main.ts`, `api/src/jobs/triage-worker.ts`, `web/src/` e `web/src/main.tsx`. Nada disso muda de lugar. O harness precisa de um lugar para scripts, regras e exemplos de violação.

## Decisão

Camadas da API (quem pode importar quem):

| Pasta | Papel | Não pode importar |
|---|---|---|
| `domain/` | tipos, erros e funções puras | nenhuma outra camada |
| `config/` | única leitura de `process.env` e de endereços padrão | |
| `repositories/` | único lugar com `@prisma/client` | `http/`, `services/` |
| `integrations/` | único lugar com `openai` | `http/`, `services/`, `repositories/` |
| `services/` | regras de negócio | `express`, `multer`, `http/` |
| `http/` | Express: rotas, middlewares, tradução para JSON | `repositories/`, `@prisma/client` |
| `main.ts` | composição: cria serviços e sobe o app | |
| `jobs/` | processos separados; compõem os próprios serviços | `http/` |

No front, `web/src/config/` é o único lugar com `import.meta.env`, e `web/` não importa nada de `api/` (os tipos do contrato ficam em `web/src/api/types.ts`).

Pastas novas, fora das fixas:

- `scripts/`: subir, derrubar, gates, check.
- `lint/grit/`: plugins GritQL do Biome. `lint/violacoes/`: exemplos de violação, no formato do `kit-gates/`.
- `.githooks/`: hooks versionados.
- `bruno/`: coleção de testes da API.
- `docs/adrs/` e `agent_docs/`: decisões e detalhe para agentes.
- `var/` (fora do git): estado de cada cópia (portas, PIDs, logs e anexos).

## Consequências

`http/` recebe os serviços prontos por parâmetro, então nunca precisa conhecer um repositório. As ferramentas de gate ficam num `package.json` na raiz, separado das dependências de `api/` e `web/`.
