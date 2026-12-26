#!/usr/bin/env bash
# Planta cada violação de lint/violacoes/ (formato do kit-gates/) e confere que os gates barram.
# Uso: bash scripts/exemplos.sh [regra]    ex.: bash scripts/exemplos.sh R1
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
cp "$ROOT/kit-gates/verificar.sh" "$TMP/verificar.sh"
cp -R "$ROOT/lint/violacoes" "$TMP/violacoes"
bash "$TMP/verificar.sh" "$ROOT" "node scripts/gates.mjs" ${1:+"$1"}
