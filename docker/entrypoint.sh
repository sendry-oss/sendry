#!/bin/sh
set -e

case "$1" in
  web)
    exec node /app/web/apps/web/server.js
    ;;
  worker)
    exec node /app/worker/dist/index.js
    ;;
  migrate)
    exec node /app/worker/dist/migrate.js
    ;;
  *)
    exec "$@"
    ;;
esac
