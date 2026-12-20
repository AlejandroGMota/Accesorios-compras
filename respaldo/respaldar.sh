#!/usr/bin/env bash
#
# Respaldo diario de Firestore de la lista de accesorios: respaldar.js lo lee
# todo, aquí se cifra con age (solo la llave PÚBLICA vive en la VM) y se copia
# fuera con rclone. Mismo esquema que deploy/backup.sh del ScrumBoard.
#
# Variables (todas con valor por omisión salvo la cuenta):
#   FIREBASE_SERVICE_ACCOUNT  JSON de la cuenta de servicio de solo lectura.
#                             Mejor desde un archivo: FIREBASE_SERVICE_ACCOUNT_FILE
#   RESPALDO_DIR              carpeta local                   (/var/backups/accesorios)
#   RECIPIENTS                archivo con la llave pública age (~/accesorios-respaldo/recipient.txt)
#   RCLONE_DESTINO            remoto:carpeta de rclone        (r2:accesorios-backups/firestore)
#   DIAS_LOCAL                días que se guardan en la VM    (7)
#   NODE_CMD                  cómo correr Node 24             (node); con Docker, ver el README
#
# Instalación y cron: respaldo/README.md.

set -euo pipefail

DIR_SCRIPT=$(cd "$(dirname "$0")" && pwd)
RESPALDO_DIR=${RESPALDO_DIR:-/var/backups/accesorios}
RECIPIENTS=${RECIPIENTS:-$HOME/accesorios-respaldo/recipient.txt}
RCLONE_DESTINO=${RCLONE_DESTINO:-r2:accesorios-backups/firestore}
DIAS_LOCAL=${DIAS_LOCAL:-7}
NODE_CMD=${NODE_CMD:-node}

log() { echo "[$(date -Is)] $*"; }

# Sin llave pública no hay respaldo, en vez de uno en claro que parezca el de siempre
test -s "$RECIPIENTS" || { log "ERROR: no hay llave age en $RECIPIENTS"; exit 1; }

if [[ -z "${FIREBASE_SERVICE_ACCOUNT:-}" && -n "${FIREBASE_SERVICE_ACCOUNT_FILE:-}" ]]; then
  FIREBASE_SERVICE_ACCOUNT=$(cat "$FIREBASE_SERVICE_ACCOUNT_FILE")
  export FIREBASE_SERVICE_ACCOUNT
fi

umask 077   # el .tar.gz en claro existe unos segundos: que solo lo lea este usuario
mkdir -p "$RESPALDO_DIR"

log "leyendo Firestore"
# NODE_CMD sin comillas a propósito: puede ser «docker run … node»
# shellcheck disable=SC2086
PAQUETE=$($NODE_CMD "$DIR_SCRIPT/respaldar.js" "$RESPALDO_DIR" | tee /dev/stderr | tail -n 1)
test -s "$PAQUETE" || { log "ERROR: respaldar.js no dejó el paquete"; exit 1; }

log "cifrando"
age -R "$RECIPIENTS" -o "${PAQUETE}.age" "$PAQUETE"
rm -f "$PAQUETE"

if command -v rclone >/dev/null 2>&1 && rclone listremotes | grep -q "^${RCLONE_DESTINO%%:*}:"; then
  log "copiando fuera de la VM a $RCLONE_DESTINO"
  rclone copyto "${PAQUETE}.age" "${RCLONE_DESTINO}/$(basename "${PAQUETE}.age")"
else
  log "AVISO: sin copia fuera de la VM: el remoto de rclone «${RCLONE_DESTINO%%:*}» no está configurado."
fi

# Solo los cifrados viejos de este respaldo; nada más de la carpeta
find "$RESPALDO_DIR" -maxdepth 1 -name 'respaldo-firestore-*.tar.gz.age' -mtime +"$DIAS_LOCAL" -delete

log "listo: ${PAQUETE}.age"
