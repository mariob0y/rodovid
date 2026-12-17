#!/bin/sh
# Диск /data Fly підключає від імені root. Віддаємо його користувачу node і запускаємо сервер
# уже від node, не від root: навіть помилка в сервері не дасть керувати всією машиною.
set -e
mkdir -p "${RODOVID_DATA:-/data}"
chown -R node:node "${RODOVID_DATA:-/data}"
exec setpriv --reuid=node --regid=node --init-groups "$@"
