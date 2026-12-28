#!/bin/bash
# Roda na VM 1. Uso: ./vm/executar.sh teste | ./vm/executar.sh oficial NOME
cd "$(dirname "$0")/.."
export PATH="$HOME/.nvm/versions/node/v24.23.0/bin:$PATH"
IP=$(hostname -I | tr ' ' '\n' | grep '^192\.168\.0\.' | head -1)
case "$1" in
  teste) exec node src/index.js --via http://127.0.0.1:8080 --conexoes 4 --maximo 150 --nome teste --ip "$IP" ;;
  oficial) [ -n "$2" ] || { echo "Informe o nome"; exit 2; }
    exec node src/index.js --via http://127.0.0.1:8080 --conexoes 4 --maximo 150 --oficial --nome "$2" --ip "$IP" ;;
  *) sed -n 2p "$0"; exit 2 ;;
esac
