#!/bin/bash
# Uso: ./vm/projeto.sh iniciar | parar | estado | falso [opções]
set -e
cd "$(dirname "$0")/.."
export PATH="$HOME/.nvm/versions/node/v24.23.0/bin:$PATH"
export PM2_HOME="$HOME/.pm2-entrega" # separado do PM2 dos outros projetos
case "$1" in
  iniciar) pm2 startOrRestart vm/pm2.config.cjs --update-env ;;
  parar) pm2 kill ;;
  estado) pm2 list ;;
  falso) shift; exec node servidor-falso/index.js --host 0.0.0.0 --porta 5432 "$@" ;;
  *) sed -n 2p "$0"; exit 2 ;;
esac
