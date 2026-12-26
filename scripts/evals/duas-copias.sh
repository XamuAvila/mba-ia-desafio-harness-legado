#!/usr/bin/env bash
# Eval do ambiente: a cópia atual e uma worktree temporária sobem juntas, isoladas, e derrubar uma não afeta a outra.
set -eu
A=$(cd "$(dirname "$0")/../.." && pwd -P)
TMP=$(mktemp -d)
B=$TMP/copia-b
a_ja_estava=0
[ -f "$A/var/api.pid" ] && kill -0 "$(cat "$A/var/api.pid")" 2>/dev/null && a_ja_estava=1

limpar() {
  [ -f "$B/scripts/derrubar.sh" ] && bash "$B/scripts/derrubar.sh" --volumes >/dev/null 2>&1 || true
  git -C "$A" worktree remove --force "$B" >/dev/null 2>&1 || true
  rm -rf "$TMP"
  [ "$a_ja_estava" -eq 1 ] || bash "$A/scripts/derrubar.sh" >/dev/null 2>&1 || true
}
trap limpar EXIT

ambiente() { sed -n "s/^$2=//p" "$1/var/ambiente.env"; }

echo "== sobe a cópia atual, duas vezes"
bash "$A/scripts/subir.sh"
bash "$A/scripts/subir.sh"
echo "== sobe a segunda cópia"
git -C "$A" worktree add --detach "$B" HEAD
bash "$B/scripts/subir.sh"

node "$A/scripts/evals/duas-copias.mjs" "$A/var/ambiente.env" "$B/var/ambiente.env"

echo "== derruba a segunda; a primeira continua"
api_a=$(ambiente "$A" API_URL)
api_b=$(ambiente "$B" API_URL)
bash "$B/scripts/derrubar.sh"
curl -fsS "$api_a/api/health" >/dev/null
if curl -fsS "$api_b/api/health" >/dev/null 2>&1; then echo "falhou: API da copia-b continua no ar" >&2; exit 1; fi
bash "$B/scripts/subir.sh"
curl -fsS "$(ambiente "$B" API_URL)/api/health" >/dev/null
echo "== hook na segunda cópia (worktree descartável)"
[ "$(git -C "$B" config core.hooksPath)" = ".githooks" ]
bloqueia() {
  printf '%b' "$1" >"$B/api/src/services/teste-hook.ts"
  git -C "$B" add api/src/services/teste-hook.ts
  if git -C "$B" commit -qm "teste do hook" >/dev/null 2>&1; then echo "falhou: o hook deixou passar $2" >&2; exit 1; fi
  git -C "$B" reset -q
  rm "$B/api/src/services/teste-hook.ts"
  echo "hook bloqueou: $2"
}
bloqueia "export const total: number = 'muitos'\n" "erro de tipo"
bloqueia "export function f(): number {\n  const sobra = 1\n  return 2\n}\n" "variável sem uso"
echo "eval de ambiente: ok"
