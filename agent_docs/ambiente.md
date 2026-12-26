# Ambiente

`scripts/subir.sh` sobe, por cópia: um projeto do Docker Compose (Postgres próprio, só em 127.0.0.1), API, worker e
front. Portas livres a partir de 5432, 4000 e 5173; a subida seguinte reaproveita as mesmas quando livres.

| O quê | Onde |
|---|---|
| portas, URLs, banco, pasta de anexos, nome do projeto | `var/ambiente.env` |
| logs | `var/api.log`, `var/worker.log`, `var/web.log`, `var/prisma.log` |
| PIDs | `var/api.pid`, `var/worker.pid`, `var/web.pid` |
| anexos | `var/uploads/` |

Os processos não recarregam sozinhos na API e no worker: depois de editar, rode `npm run subir` de novo.

Subida travada por outra: apague a pasta `balcao-subir.lock` em `$TMPDIR` (ou `/tmp`).

Falha de triagem proposital: coloque `[falha-ia]` no título do chamado.

## Testes de integração

Precisam de um banco `balcao_test` no Postgres da cópia. Na raiz, com o ambiente no ar:

```bash
projeto=$(sed -n 's/^PROJETO=//p' var/ambiente.env)
url=$(sed -n 's/^DATABASE_URL=//p' var/ambiente.env)_test
docker compose -p "$projeto" exec db createdb -U balcao balcao_test   # só na primeira vez
(cd api && DATABASE_URL=$url npx prisma migrate deploy && DATABASE_URL_TEST=$url npm run test:integration)
```

## Coleção Bruno

`bruno/` cobre login das três contas, abertura de chamado, anexo e triagem:

```bash
cd bruno && npx -y @usebruno/cli@4.4.0 run --env local --env-var "baseUrl=$(sed -n 's/^API_URL=//p' ../var/ambiente.env)"
```

O `baseUrl` de `bruno/environments/local.bru` é só o padrão da porta 4000, que pode ser a API de outra cópia: passe
sempre o `API_URL` desta, como acima.

O `.mcp.json` registra o Bruno MCP oficial (`@usebruno/mcp`) apontando para essa pasta. Nas ferramentas que executam
requisições, use o ambiente `local` com `variables: {"baseUrl": "<API_URL de var/ambiente.env>"}`.
