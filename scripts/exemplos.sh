#!/usr/bin/env bash
# Planta cada violação de lint/violacoes/ (formato do kit-gates/) e confere que os gates barram. Depois planta cada
# mudança legítima de lint/permitidos/ e confere que os gates passam sem nenhuma linha.
# Uso: bash scripts/exemplos.sh [regra]    ex.: bash scripts/exemplos.sh R1
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
TMP=$(mktemp -d)
PLANTADOS=$TMP/plantados
: > "$PLANTADOS"
desfazer() {
  while IFS= read -r arquivo; do rm -f "$ROOT/$arquivo"; done < "$PLANTADOS"
  : > "$PLANTADOS"
}
trap 'desfazer; rm -rf "$TMP"' EXIT
falhas=0

# O kit só planta em "dependencies"; a cópia aceita também `secao=` no manifesto (ex.: peerDependencies).
sed 's/"dependencies\.\$2=\$3"/"$(campo secao "$VDIR\/manifesto" | grep . || echo dependencies).$2=$3"/' \
  "$ROOT/kit-gates/verificar.sh" > "$TMP/verificar.sh"
grep -q 'campo secao' "$TMP/verificar.sh" || { echo "kit-gates mudou: ajuste o sed de scripts/exemplos.sh" >&2; exit 2; }
cp -R "$ROOT/lint/violacoes" "$TMP/violacoes"
bash "$TMP/verificar.sh" "$ROOT" "node scripts/gates.mjs" ${1:+"$1"} || falhas=1

echo
echo "Mudanças legítimas (os gates têm que passar):"
for exemplo in "$ROOT"/lint/permitidos/${1:+"$1"-}*/; do
  [ -d "$exemplo" ] || continue
  nome=$(basename "$exemplo")
  while IFS= read -r modelo; do
    destino=${modelo#"${exemplo}arquivos/"}
    destino=${destino%.modelo}
    [ ! -e "$ROOT/$destino" ] || { echo "$nome: $destino já existe" >&2; exit 2; }
    mkdir -p "$(dirname "$ROOT/$destino")"
    cp "$modelo" "$ROOT/$destino"
    echo "$destino" >> "$PLANTADOS"
  done < <(find "${exemplo}arquivos" -type f -name '*.modelo')
  if saida=$(cd "$ROOT" && node scripts/gates.mjs 2>&1); then
    echo "  $nome ... passou"
  else
    echo "  $nome ... ACUSADA"
    printf '%s\n' "$saida" | sed -n '/^Detalhes:/,/^$/p'
    falhas=1
  fi
  desfazer
done

if [ $falhas -eq 0 ]; then
  echo "Resultado: violações barradas e mudanças legítimas aceitas."
fi
exit $falhas
