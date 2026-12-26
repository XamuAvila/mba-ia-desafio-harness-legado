#!/usr/bin/env bash
# Sobe o Balcão desta cópia: Postgres próprio, migrations, seed, API, worker e front.
# Pode rodar quantas vezes quiser: os processos são reiniciados e o banco é mantido.
set -eu
. "$(dirname "$0")/lib.sh"
cd "$ROOT"

for cmd in node npm git docker curl; do
  command -v "$cmd" >/dev/null || { echo "falta o comando: $cmd" >&2; exit 1; }
done
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' || { echo "precisa de Node 22 ou mais novo" >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "o Docker não está respondendo" >&2; exit 1; }
mkdir -p "$VAR/uploads"

# Trava entre cópias: sem ela, duas subidas simultâneas podem escolher a mesma porta.
TRAVA=${TMPDIR:-/tmp}/balcao-subir.lock
i=0
until mkdir "$TRAVA" 2>/dev/null; do
  i=$((i + 1))
  [ $i -lt 600 ] || { echo "outra subida está travada; se não houver nenhuma, apague $TRAVA" >&2; exit 1; }
  sleep 1
done
trap 'rmdir "$TRAVA" 2>/dev/null || true' EXIT
trap 'exit 130' INT TERM

parar_processos

# npm ci só quando o lockfile muda.
instalar() {
  local dir=$1 marca soma
  marca=$dir/node_modules/.balcao-lock
  soma=$(cksum <"$dir/package-lock.json")
  if [ ! -f "$marca" ] || [ "$(cat "$marca")" != "$soma" ]; then
    echo "instalando dependências de ${dir#"$ROOT"/}"
    (cd "$dir" && npm ci --no-audit --no-fund --loglevel=error)
    printf '%s\n' "$soma" >"$marca"
  fi
}
instalar "$ROOT"
instalar "$ROOT/api"
instalar "$ROOT/web"

# O hook de pre-commit fica ativo depois da primeira subida, sem passo extra.
git config core.hooksPath .githooks

porta_livre() {
  node "$ROOT/scripts/porta-livre.mjs" "$@"
}

# Banco: reaproveita a porta do container desta cópia, se ele já estiver no ar.
DB_PORT=$(BALCAO_DB_PORT=5432 compose port db 5432 2>/dev/null | sed -n 's/.*://p' || true)
if [ -z "$DB_PORT" ] || [ "$DB_PORT" = "0" ]; then
  DB_PORT=$(porta_livre 5432 "$(anterior DB_PORT)")
fi
BALCAO_DB_PORT=$DB_PORT compose up -d --wait --quiet-pull

API_PORT=$(porta_livre 4000 "$(anterior API_PORT)")
WEB_PORT=$(porta_livre 5173 "$(anterior WEB_PORT)")

export DATABASE_URL=postgresql://balcao:balcao@127.0.0.1:$DB_PORT/balcao
export UPLOAD_DIR=$VAR/uploads
export PORT=$API_PORT
export WEB_ORIGIN=http://localhost:$WEB_PORT
export VITE_API_URL=http://localhost:$API_PORT
export AI_MODE=${AI_MODE:-fake}

cat >"$AMBIENTE" <<AMB
PROJETO=$PROJETO
DB_PORT=$DB_PORT
API_PORT=$API_PORT
WEB_PORT=$WEB_PORT
DATABASE_URL=$DATABASE_URL
UPLOAD_DIR=$UPLOAD_DIR
API_URL=$VITE_API_URL
WEB_URL=$WEB_ORIGIN
AMB

(
  cd "$ROOT/api"
  npx --no-install prisma generate >"$VAR/prisma.log" 2>&1 &&
    npx --no-install prisma migrate deploy >>"$VAR/prisma.log" 2>&1 &&
    node --import tsx prisma/seed.ts
) || { cat "$VAR/prisma.log" >&2; exit 1; }

# set -m dá um grupo de processos a cada serviço, para o derrubar encerrar a árvore inteira.
# Os caminhos absolutos identificam de qual cópia é cada processo.
set -m
cd "$ROOT/api"
nohup node --import tsx "$ROOT/api/src/main.ts" >"$VAR/api.log" 2>&1 </dev/null &
echo $! >"$VAR/api.pid"
nohup node --import tsx "$ROOT/api/src/jobs/triage-worker.ts" >"$VAR/worker.log" 2>&1 </dev/null &
echo $! >"$VAR/worker.pid"
cd "$ROOT/web"
nohup node "$ROOT/web/node_modules/vite/bin/vite.js" --port "$WEB_PORT" --strictPort >"$VAR/web.log" 2>&1 </dev/null &
echo $! >"$VAR/web.pid"
set +m
cd "$ROOT"

pronto=0
for _ in $(seq 1 120); do
  for nome in api worker web; do
    vivo "$nome" || { echo "o processo $nome caiu; veja $VAR/$nome.log:" >&2; tail -20 "$VAR/$nome.log" >&2; parar_processos; exit 1; }
  done
  if curl -fsS "$VITE_API_URL/api/health" >/dev/null 2>&1 && curl -fsS "$WEB_ORIGIN" >/dev/null 2>&1; then
    pronto=1
    break
  fi
  sleep 0.5
done
[ $pronto -eq 1 ] || { echo "API ou front não responderam em 60s; veja $VAR/*.log" >&2; parar_processos; exit 1; }

cat <<FIM

Balcão no ar ($PROJETO)
  Front:   $WEB_ORIGIN
  API:     $VITE_API_URL
  Banco:   $DATABASE_URL
  Anexos:  $UPLOAD_DIR
  Logs:    $VAR/{api,worker,web}.log
  Derrubar: bash scripts/derrubar.sh
FIM
