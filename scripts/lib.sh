# Funções comuns de subir.sh e derrubar.sh. Compatível com o bash 3.2 do macOS.
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
VAR=$ROOT/var
AMBIENTE=$VAR/ambiente.env
# Um projeto do compose por cópia: o nome da pasta ajuda a ler, o hash do caminho garante que é único.
PROJETO=balcao-$(basename "$ROOT" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9')-$(printf %s "$ROOT" | cksum | cut -d' ' -f1)

compose() {
  docker compose -p "$PROJETO" -f "$ROOT/docker-compose.yml" "$@"
}

# Valor gravado na subida anterior desta cópia (vazio se não houver).
anterior() {
  [ -f "$AMBIENTE" ] && sed -n "s/^$1=//p" "$AMBIENTE" || true
}

vivo() {
  [ -f "$VAR/$1.pid" ] || return 1
  local pid
  pid=$(cat "$VAR/$1.pid")
  # O PID pode ter sido reaproveitado depois de um reboot: só vale se o comando for desta cópia.
  ps -ww -o command= -p "$pid" 2>/dev/null | grep -qF -- "$ROOT"
}

parar_processos() {
  local nome pid i
  for nome in web worker api; do
    if vivo "$nome"; then
      pid=$(cat "$VAR/$nome.pid")
      # Cada processo foi iniciado no próprio grupo (set -m): o sinal alcança os filhos.
      kill -TERM -- "-$pid" 2>/dev/null || true
      i=0
      while kill -0 -- "-$pid" 2>/dev/null && [ $i -lt 50 ]; do
        sleep 0.1
        i=$((i + 1))
      done
      kill -KILL -- "-$pid" 2>/dev/null || true
    fi
    rm -f "$VAR/$nome.pid"
  done
}
