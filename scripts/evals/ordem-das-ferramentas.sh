#!/usr/bin/env bash
# Eval dos gates: a lista final não depende de qual ferramenta termina primeiro. Roda os gates numa cópia
# temporária, com a mesma violação, atrasando ora o Biome, ora o dependency-cruiser, e compara as saídas.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

(cd "$ROOT" && git ls-files -z -co --exclude-standard | tar --null -cf - -T -) | tar -xf - -C "$TMP"
git -C "$TMP" init -q
ln -s "$ROOT/api/node_modules" "$TMP/api/node_modules"
ln -s "$ROOT/web/node_modules" "$TMP/web/node_modules"
mkdir -p "$TMP/node_modules/.bin"
for item in "$ROOT"/node_modules/* "$ROOT"/node_modules/.bin/*; do
  ln -s "$item" "$TMP/${item#"$ROOT"/}"
done
printf "export const resumoIa = require('openai')\n" >"$TMP/api/src/jobs/resumo-ia.ts"

rodar() { # $1 ferramenta atrasada
  local bin=$TMP/node_modules/.bin/$1
  rm "$bin"
  printf '#!/bin/sh\nsleep 5\nexec "%s" "$@"\n' "$ROOT/node_modules/.bin/$1" >"$bin"
  chmod +x "$bin"
  (cd "$TMP" && node scripts/gates.mjs) >"$TMP/$1.txt" || true
  rm "$bin"
  ln -s "$ROOT/node_modules/.bin/$1" "$bin"
}

rodar biome
rodar depcruise
if ! grep -qx 'G7 api/src/jobs/resumo-ia.ts' "$TMP/biome.txt"; then
  echo "falhou: a violação plantada não apareceu" >&2
  cat "$TMP/biome.txt" >&2
  exit 1
fi
if ! diff "$TMP/biome.txt" "$TMP/depcruise.txt"; then
  echo "falhou: a saída mudou com a ordem das ferramentas" >&2
  exit 1
fi
echo "eval de ordem das ferramentas: ok"
