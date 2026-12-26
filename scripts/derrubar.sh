#!/usr/bin/env bash
# Encerra tudo que a subida desta cópia iniciou: front, worker, API e o Postgres dela.
# O volume do banco é mantido; "derrubar.sh --volumes" apaga os dados.
set -eu
. "$(dirname "$0")/lib.sh"

parar_processos
BALCAO_DB_PORT=5432 compose down "$@"
echo "Balcão derrubado ($PROJETO)"
