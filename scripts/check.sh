#!/usr/bin/env bash
# Check completo: gates, violações plantadas, duas cópias no ar, coleção Bruno e blackbox.
# Precisa do git status limpo e do Docker. Os gates sozinhos: npm run gates.
set -u
cd "$(dirname "$0")/.." || exit 2
falhas=0
passo() {
  echo "== $1"
  local nome=$1
  shift
  "$@" || { echo "FALHOU: $nome"; falhas=$((falhas + 1)); }
}
api_url() { sed -n 's/^API_URL=//p' var/ambiente.env; }
bruno() { (cd bruno && npx -y @usebruno/cli@4.4.0 run --env local --env-var "baseUrl=$(api_url)"); }
blackbox() { (cd blackbox && npm ci --no-audit --no-fund --loglevel=error && API_URL=$(api_url) npm test); }

passo "gates" node scripts/gates.mjs
passo "violações do kit-gates" bash kit-gates/verificar.sh . "node scripts/gates.mjs"
passo "violações de lint/violacoes" bash scripts/exemplos.sh
passo "duas cópias no ar, isolamento e hook" bash scripts/evals/duas-copias.sh
passo "subida da cópia atual" bash scripts/subir.sh
passo "coleção Bruno" bruno
passo "suíte caixa-preta" blackbox

[ $falhas -eq 0 ] && echo "check: tudo verde" || echo "check: $falhas passo(s) falharam"
exit $falhas
