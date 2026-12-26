# Arquitetura

Fluxo de uma requisição: `http/routes/*` → `services/*` → `repositories/*` → Postgres.

| Quero | Onde |
|---|---|
| nova rota | `api/src/http/routes/`, como função que recebe o serviço; registre em `api/src/http/app.ts` |
| regra de negócio | `api/src/services/`, com teste `*.test.ts` ao lado |
| consulta ao banco | `api/src/repositories/` (interface + objeto); ligue no serviço em `api/src/main.ts` |
| erro com status e código | `throw new AppError(status, code, message)` |
| formato JSON de chamado e resposta | `api/src/http/serializers.ts` |
| variável de ambiente | `api/src/config/settings.ts` (o banco fica em `api/src/config/env.ts`) |
| IA (fake e OpenAI) | `api/src/integrations/ai-client.ts` |
| triagem | `api/src/services/triage-service.ts`, chamada pelo worker |
| tipo do contrato no front | `web/src/api/types.ts` |
| chamada HTTP no front | `web/src/api/`; a URL da API vem de `web/src/config/env.ts` |

## Detalhes que o código não grita

- `config/settings.ts` não pode exigir variável nenhuma: os testes unitários o importam sem `.env`.
- `POST /api/tickets/:id/suggest-reply` devolve 403 ao cliente antes de procurar o chamado.
- Download de anexo usa `res.sendFile(nome, { root })`: sem `root`, um caminho com pasta iniciada por ponto
  (worktrees em `.algo/`) viraria 404.
- A triagem é sequencial de propósito (ordem de abertura, uma chamada de IA por vez).
- O nome original do anexo chega em latin1 pelo multer; a API devolve como sempre devolveu.
