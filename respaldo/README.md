# Respaldo diario de Firestore

El proyecto está en el plan Spark, que no tiene exportaciones programadas. Esto
lo suple: cada noche lee **todas las colecciones de nivel superior** (la lista,
compras, ventas, hidrogel, locales…), deja un `.tar.gz` con un JSON por
colección, lo cifra con [age](https://age-encryption.org) y lo copia fuera de la
VM con rclone. Es el mismo esquema que el respaldo del ScrumBoard.

| Archivo | Qué hace |
|---|---|
| `respaldar.js` | Lee Firestore con una cuenta de servicio y deja `respaldo-firestore-AAAA-MM-DD.tar.gz` |
| `respaldar.sh` | Corre lo anterior, cifra con la llave **pública** de age, borra el paquete en claro, copia con rclone y guarda 7 días en la VM |
| `restaurar.js` | Vuelve a escribir un respaldo en un **proyecto de prueba** o en el emulador |
| `firestore.js` | Token de la cuenta de servicio (igual que hidrogel-mcp) y llamadas REST con paginación y reintentos |

Node 24 sin dependencias: no hay `npm install`.

## Qué guarda

- Cada documento tal como lo da la API REST: `fields` con sus tipos
  (`timestampValue`, `integerValue`, `doubleValue`, `nullValue`, mapas,
  arreglos), más su ruta y sus fechas de creación y cambio. Restaurar devuelve
  los mismos tipos: una fecha sigue siendo Timestamp y un 2 sigue siendo entero
- `manifiesto.json` con el proyecto, la hora y cuántos documentos trae cada colección
- Solo colecciones de nivel superior: la app no usa subcolecciones hoy. Si algún
  día las usa, hay que agregarlas aquí
- Cada respaldo lee cada documento una vez: en el plan Spark cuenta contra las
  50,000 lecturas gratis al día

## Instalar en la VM (lo hace Claude Code)

1. Cuenta de servicio **solo de lectura** en Google Cloud del proyecto de
   Firebase: rol `Cloud Datastore Viewer`. Su JSON en
   `~/accesorios-respaldo/cuenta.json` con permisos `600`. No es la de
   hidrogel-mcp, que puede escribir
2. La llave **pública** de age en `~/accesorios-respaldo/recipient.txt` (la
   privada nunca va a la VM)
3. El remoto de rclone (`r2:` o el que uses) y la carpeta destino
4. Copiar `respaldo/` a `~/accesorios-respaldo/` y `chmod +x respaldar.sh`
5. `sudo mkdir -p /var/backups/accesorios && sudo chown ubuntu: /var/backups/accesorios`
6. Probarlo a mano una vez:
   ```sh
   FIREBASE_SERVICE_ACCOUNT_FILE=~/accesorios-respaldo/cuenta.json ~/accesorios-respaldo/respaldar.sh
   ```
7. `crontab -e`:
   ```cron
   PATH=/usr/local/bin:/usr/bin:/bin
   47 3 * * *  FIREBASE_SERVICE_ACCOUNT_FILE=/home/ubuntu/accesorios-respaldo/cuenta.json RCLONE_DESTINO=r2:accesorios-backups/firestore /home/ubuntu/accesorios-respaldo/respaldar.sh >> /var/log/accesorios-respaldo.log 2>&1
   ```
   La línea `PATH` hace falta porque rclone vive en `/usr/local/bin`, que cron no
   tiene. Va a las 3:47 para no chocar con el del ScrumBoard (3:17)

Si la VM no tiene Node 24, con Docker:

```sh
NODE_CMD="docker run --rm -e FIREBASE_SERVICE_ACCOUNT -e RESPALDO_TZ -u $(id -u):$(id -g) \
  -v /home/ubuntu/accesorios-respaldo:/home/ubuntu/accesorios-respaldo:ro \
  -v /var/backups/accesorios:/var/backups/accesorios node:24-alpine node"
```

Variables de `respaldar.sh`: `RESPALDO_DIR` (`/var/backups/accesorios`),
`RECIPIENTS` (`~/accesorios-respaldo/recipient.txt`), `RCLONE_DESTINO`
(`r2:accesorios-backups/firestore`), `DIAS_LOCAL` (7), `NODE_CMD` (`node`),
`RESPALDO_TZ` (`America/Mexico_City`, para la fecha del nombre). Sin llave
pública no hace nada: así nunca queda un respaldo en claro que parezca el de siempre.

La limpieza de lo viejo en R2 va por una regla de ciclo de vida del bucket, no
desde aquí.

## Restaurar

Siempre a un proyecto de prueba o al emulador. Sin `--proyecto` no corre, y si
el proyecto es el mismo de donde salió el respaldo (producción) se niega salvo
con `--sobre-produccion` **y** escribiendo `RESTAURAR <proyecto>` a mano.

```sh
# 1. Descifrar donde está la llave privada (no en la VM)
age -d -i ~/.config/age/accesorios-respaldo.key -o respaldo.tar.gz respaldo-firestore-2026-12-19.tar.gz.age

# 2a. Al emulador (firebase emulators:start --only firestore)
node respaldo/restaurar.js respaldo.tar.gz --emulador localhost:8080 --proyecto demo-accesorios

# 2b. A un proyecto de prueba, con una cuenta que pueda escribir ahí (Cloud Datastore User)
FIREBASE_SERVICE_ACCOUNT="$(cat cuenta-pruebas.json)" node respaldo/restaurar.js respaldo.tar.gz --proyecto mi-proyecto-de-prueba

# Solo algunas colecciones
node respaldo/restaurar.js respaldo.tar.gz --emulador localhost:8080 --proyecto demo-accesorios --colecciones items,locales
```

Pregunta el id del proyecto antes de escribir (`--confirmo <id>` lo contesta en
un script). Escribe cada documento completo con su mismo id: el que ya existe se
reemplaza y lo que no está en el respaldo se queda. No borra nada.

Un respaldo que nadie ha restaurado es una hipótesis: conviene restaurar uno en
el emulador una vez al mes y abrir la lista contra él.

## Pruebas

`node --test tests/respaldo.test.js`: token con una llave generada en la
prueba, paginación, tipos, reintentos (429 y 5xx), errores 403, paquete y
restauración en lotes de 500, todo con un `fetch` simulado.
