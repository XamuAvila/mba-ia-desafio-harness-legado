# ADR-003: isolamento entre cópias

Status: aceito

## Contexto

Duas worktrees precisam rodar juntas sem dividir porta, banco, anexos nem worker, e derrubar uma não pode afetar a
outra.

## Decisão

- Um projeto do Compose por cópia, nomeado pelo caminho da pasta: Postgres e volume próprios. Derrubar é só
  `compose down` do projeto da cópia. Um Postgres compartilhado exigiria contar quem ainda o usa.
- Portas livres escolhidas na subida (IPv4 e IPv6, porque um serviço preso só em `127.0.0.1` também ocupa a porta),
  reaproveitadas na subida seguinte. Uma trava evita que duas subidas simultâneas escolham a mesma.
- A API recebe `PORT`, `WEB_ORIGIN` (CORS) e `UPLOAD_DIR`; o front recebe `VITE_API_URL` e a porta pela linha de
  comando.
- API, worker e front rodam como processos `node` com caminho absoluto, cada um no próprio grupo: o derrubar
  encerra a árvore e só o que pertence à cópia.
- Estado em `var/` (fora do git).

## Consequências

Um container de Postgres por cópia custa memória, e o volume sobrevive ao derrubar (apague com
`npm run derrubar -- --volumes`). API e worker não recarregam sozinhos: basta subir de novo.
