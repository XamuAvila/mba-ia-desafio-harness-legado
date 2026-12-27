#!/usr/bin/env bash
# Planta cada violação de lint/violacoes/ (formato do kit-gates/) e confere que os gates barram.
# Uso: bash scripts/exemplos.sh [regra]    ex.: bash scripts/exemplos.sh R1
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
# O kit só planta em "dependencies"; a cópia aceita também `secao=` no manifesto (ex.: peerDependencies).
sed 's/"dependencies\.\$2=\$3"/"$(campo secao "$VDIR\/manifesto" | grep . || echo dependencies).$2=$3"/' \
  "$ROOT/kit-gates/verificar.sh" > "$TMP/verificar.sh"
grep -q 'campo secao' "$TMP/verificar.sh" || { echo "kit-gates mudou: ajuste o sed de scripts/exemplos.sh" >&2; exit 2; }
cp -R "$ROOT/lint/violacoes" "$TMP/violacoes"
bash "$TMP/verificar.sh" "$ROOT" "node scripts/gates.mjs" ${1:+"$1"}
