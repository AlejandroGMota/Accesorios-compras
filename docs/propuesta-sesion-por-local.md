# Propuesta: sesión por local con enlace de activación (F2 de seguridad)

Estado: **propuesta**, sin código. Se implementa después del 3 de enero de 2027, con las respuestas de «Para decidir».
Fecha: 19 dic 2026. Parte de las reglas v6 (PR #7, unido).

## En una línea

Cada celular de cada local se activa **una vez** con un enlace que generas en admin.html. El enlace lleva un código de un solo uso que un pequeño servicio en la VM cambia por una sesión de Firebase con el local adentro. Desde ahí el celular entra solo, sin contraseña, y las reglas v7 cierran la lectura y la escritura a quien no tenga sesión. Cada celular se puede revocar desde admin.html.

Recomiendo:
- poner el servicio aparte de hidrogel-mcp;
- que la revocación sea inmediata, con un documento por celular que las reglas consultan;
- leer solo lo del propio local, menos el catálogo de modelos de venta.html.

---

## 1. Lo que se copia de Despensa

Despensa (`web/lista.js`) resolvió algo parecido para una sola persona:

- La liga es `https://despensa…/#t=<token>`. El token va **después del `#`**, así que el navegador no lo manda al servidor, no queda en los logs de nginx y no viaja en el `Referer`.
- El JS lo guarda en `localStorage` y lo **borra de la URL** con `history.replaceState`, también del historial.
- Si el servidor contesta 401, borra el token y enseña «abre tu liga otra vez», con una caja para pegar la liga.

Aquí se usa lo mismo, con dos diferencias:

1. **El código no es la llave permanente.** En Despensa el token sirve para siempre y es el mismo en todos lados. Aquí el código se usa una vez y caduca. Lo que se queda en el celular es una sesión de Firebase, que se puede revocar por celular.
2. **No hay que mandar el token en cada petición.** El SDK de Firebase ya guarda la sesión (persistencia `LOCAL`, en IndexedDB) y la renueva sola. Las reglas la ven como `request.auth`.

## 2. El flujo completo

### 2.1 Generar el enlace (admin.html, con tu login de siempre)

En la tarjeta de cada local hay un botón **«Activar un celular»**:

```
┌ Santa Gertrudis ────────────────────────┐
│ Celulares activos                        │
│  · Celular de Ana     activo · 3 ene     │  [Revocar]
│  · Celular del local  activo · 4 ene     │  [Revocar]
│ [ Activar un celular ]                   │
└──────────────────────────────────────────┘
```

1. Escribes de quién es el celular: «Celular de Ana».
2. admin.html genera un código aleatorio de 128 bits (`crypto.getRandomValues`, base64url, 22 caracteres) y calcula su SHA-256 en el navegador.
3. Guarda **solo el hash** en `activaciones/{hash}`: local, nombre del celular, quién la creó y cuándo caduca (24 h).
4. Te enseña una sola vez la liga `https://accesories.alejandrogmota.com/local.html?id=santa-gertrudis#activar=<código>`, con botones **Copiar** y **Compartir** (Web Share API: WhatsApp, etc.). Para el tianguis, la liga es `index.html#activar=…`.
5. Si cierras la ventana sin copiarla, generas otra. La anterior caduca sola o la puedes borrar.

### 2.2 Activar el celular (local.html / index.html)

1. La persona abre la liga en el celular, con señal.
2. Al cargar, el JS ve `#activar=…`, borra el `#` de la URL y del historial, y hace `POST /activar` al servicio con el código.
3. El servicio contesta con un **custom token** de Firebase. El JS llama `firebase.auth().signInWithCustomToken(token)`.
4. Pantalla: «Listo. Este celular quedó activado para **Santa Gertrudis**». La lista carga como siempre.
5. Si el código ya se usó, caducó o fue revocado: «Esta liga ya no sirve. Pídele una nueva a Enrique». No se dice cuál de las tres pasó.

### 2.3 Uso diario

- El celular abre la lista y la sesión ya está. Firebase renueva solo el token de 1 h mientras haya señal.
- Sin señal, la lista abre con lo guardado (`enablePersistence` y el service worker, igual que hoy) y los cambios se suben al volver la señal.
- Si alguien abre la lista **en un celular sin activar**, ve: «Este celular no está activado. Pídele a Enrique la liga de activación», con una caja para pegar la liga, como en Despensa. No ve ningún dato.

### 2.4 Revocar

En admin.html, **Revocar** junto al celular. Marca `dispositivos/{uid}.revocado = true`. Desde la siguiente lectura o escritura, las reglas lo rechazan (§5). El celular enseña la pantalla de «no activado». No hace falta esperar a que caduque nada.

## 3. Colecciones nuevas

### `activaciones/{hashDelCódigo}`

| Campo | Tipo | Para qué |
|---|---|---|
| `local` | string | Id del local (`santa-gertrudis`) |
| `nombre` | string ≤ 60 | «Celular de Ana»; pasa al dispositivo |
| `creada` | timestamp | |
| `expira` | timestamp | `creada` + 24 h |
| `usada` | timestamp o null | La marca el servicio en la misma transacción en que crea el dispositivo |
| `dispositivo` | string o null | uid que salió de este código, para rastrear |

- El id del documento **es el hash**. El código en claro no se guarda en ningún lado: ni Firestore, ni logs, ni la VM.
- Las reglas solo dejan entrar al admin. El servicio entra con la cuenta de servicio, que se salta las reglas.
- Las caducadas se pueden borrar desde admin.html. No hace falta limpiarlas automáticamente.

### `dispositivos/{uid}`

| Campo | Tipo | Para qué |
|---|---|---|
| `local` | string | El mismo que va en el token. Se repite aquí para que admin.html liste por local |
| `nombre` | string ≤ 60 | «Celular de Ana» (editable desde admin) |
| `creado` | timestamp | |
| `revocado` | bool | Lo que consultan las reglas |
| `revocadoEn` | timestamp o null | |

- `uid` = `cel_<local>_<10 caracteres aleatorios>`, menos de 128 caracteres como pide Firebase. Así se ve de qué local es en la consola de Authentication.
- Solo lo crea el servicio. El admin lo lee, lo renombra y lo revoca. Cada celular puede leer su propio documento, para saber su nombre y su local.

## 4. Dónde vive `POST /activar`

### Qué hace

```
POST /activar   {"codigo":"<22 caracteres>"}
→ 200 {"token":"<custom token>","local":"santa-gertrudis","nombre":"Celular de Ana"}
→ 400 {"error":"Esta liga ya no sirve."}   (inválido, usado, caducado o revocado: mismo mensaje)
```

1. Valida la forma del código (22 caracteres base64url). Si no es válida, contesta 400 sin tocar Firestore.
2. Calcula el SHA-256 y lee `activaciones/{hash}` por REST con la cuenta de servicio.
3. En **una transacción** de Firestore (`beginTransaction` y `commit` por REST): revisa que exista, que `usada` sea null y que `expira` no haya pasado. Si todo está bien, marca `usada`, guarda `dispositivo` y crea `dispositivos/{uid}`. Dos aperturas al mismo tiempo de la misma liga no pueden sacar dos celulares.
4. Firma el custom token con la llave de la cuenta de servicio (RS256). Lo hace igual que hidrogel-mcp ya firma su JWT para Google (`crypto.subtle`, sin librerías). Claims, según la documentación de Firebase:
   - `iss` y `sub` = el correo de la cuenta de servicio;
   - `aud` = `https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit`;
   - `iat`; `exp` ≤ `iat` + 3600;
   - `uid`;
   - `claims: { local: "<id>" }`.

   `local` no es un nombre reservado. Firebase reserva `acr`, `amr`, `aud`, `exp`, `iat`, `iss`, `sub`, `firebase` y `user_id`, entre otros.
5. Contesta. El servicio no guarda nada más y no registra el código ni el token.

Firmar con la llave JSON **no pide ningún rol de IAM**. Firebase solo verifica que la cuenta de servicio sea del mismo proyecto. Para leer y escribir `activaciones` y `dispositivos` le basta el permiso de Datastore que ya usa hidrogel-mcp.

Del lado de nginx:
- `limit_req` (por ejemplo 5 por minuto por IP);
- `access_log off`, como en hidrogel y despensa;
- CORS solo para `https://accesories.alejandrogmota.com`.

### Opción A: dentro de hidrogel-mcp

| A favor | En contra |
|---|---|
| Ya tiene la cuenta de servicio, el contenedor, el dominio con HTTPS y `deploy.sh` | Mezcla el conector de Claude con la puerta de entrada de los locales. Un error en uno tumba al otro, y cada deploy del conector reinicia la activación |
| Una sola ruta nueva (`/activar`) en su `nginx.conf` | El dominio `hidrogel.alejandrogmota.com` no tiene que ver con la lista |
| Cero contenedores nuevos | La cuenta de servicio del conector queda con más usos. Si un día se filtra la URL del MCP, no se compromete nada de esto, pero el contenedor es el mismo |

### Opción B: servicio aparte en la VM (`accesos-api`)

| A favor | En contra |
|---|---|
| Aislado: se apaga, se revisa y se despliega solo. Unas 150 líneas, sin dependencias, como el `server.js` de hidrogel-mcp | Un contenedor más, con su `.env`, su `deploy.sh` y su entrada de nginx |
| Su propia cuenta de servicio, solo con permiso de Datastore, que se puede rotar sin tocar el conector | Una entrada DNS y un certificado más (`accesos.alejandrogmota.com`), o una ruta `/activar` en un dominio que ya exista |
| `limit_req` y logs propios, sin afectar al MCP | |

**Recomiendo B.** Es la puerta de entrada de los locales: conviene que no se caiga por un cambio del conector y que su cuenta de servicio no sirva para nada más. El costo extra es una vez, y el patrón ya existe en tres servicios de la VM (hidrogel-mcp, despensa, scrumboard). Si prefieres empezar rápido, A funciona igual y se puede mover después sin cambiar el sitio: solo cambia la URL a la que llama el JS.

## 5. Reglas v7 (borrador, no tocar `firestore.rules` hasta implementar)

La idea: quien tiene sesión de celular trae `request.auth.token.local`. Además, su documento en `dispositivos` tiene que existir y no estar revocado. Esa consulta es lo que hace la revocación inmediata: el token de Firebase dura hasta 1 h y las reglas no saben solas que se revocó. Cuesta una lectura extra por petición, que Firestore cachea dentro de la misma petición. El admin sigue igual.

```
// ---------- Sesión por celular (v7) ----------
function esCelular() {
  return request.auth != null
      && request.auth.token.local is string
      && exists(/databases/$(database)/documents/dispositivos/$(request.auth.uid))
      && get(/databases/$(database)/documents/dispositivos/$(request.auth.uid)).data.revocado == false;
}
// Un celular activado de ese local
function esDelLocal(local) {
  return esCelular() && request.auth.token.local == local;
}

match /activaciones/{hash} {
  allow read, write: if esAdmin();          // el servicio entra con cuenta de servicio
}
match /dispositivos/{uid} {
  allow read:   if esAdmin() || (request.auth != null && request.auth.uid == uid);
  allow create, delete: if false;           // solo el servicio los crea; nunca se borran
  allow update: if esAdmin()
      && request.resource.data.diff(resource.data).affectedKeys()
             .hasOnly(['nombre', 'revocado', 'revocadoEn']);
}

match /items/{itemId} {
  allow read:   if esAdmin() || esDelLocal(resource.data.local);
  allow create: if esAdmin() || (esDelLocal(request.resource.data.local) && /* campos y tipos igual que v6 */ true);
  allow update: if esAdmin() || (esDelLocal(resource.data.local)
                     && request.resource.data.local == resource.data.local
                     && /* cambios() y validación igual que v6 */ true);
  allow delete: if esAdmin() || esDelLocal(resource.data.local);
}

match /locales/{localId} {
  allow read:  if esAdmin() || esCelular();  // venta.html y la lista necesitan los nombres
  allow write: if esAdmin();
}
match /config/{docId} {
  allow read:  if esAdmin() || esCelular();
  allow write: if esAdmin();
}

// micas_compras, fundas_compras y compras: igual en las tres
match /micas_compras/{docId} {
  allow read:   if esAdmin() || esDelLocal(resource.data.local);
  allow create: if esAdmin() || (esDelLocal(request.resource.data.local) && altaRegistro());
  allow update: if esAdmin() || (esDelLocal(resource.data.local)
                     && request.resource.data.local == resource.data.local && cambioRegistro());
  allow delete: if false;
}
// fundas_compras: si en «Para decidir» se elige que el catálogo de venta.html
// siga viendo los modelos de todos los locales, aquí la lectura es
//   allow read: if esAdmin() || esCelular();

match /fundas_ventas/{docId} {
  allow read:   if esAdmin() || esDelLocal(resource.data.local);
  allow create: if esDelLocal(request.resource.data.local) && /* campos igual que v6 */ true;
  allow update: if esDelLocal(resource.data.local)
                && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['anulada'])
                && request.resource.data.anulada is bool;
  allow delete: if false;
}

// visitas_celinki, app, hidrogel_*, admins: sin cambios desde v6.
```

Dos cuidados al escribirlas de verdad:

- **Las reglas no son filtros.** Una consulta que podría traer documentos de otro local se rechaza entera. Toda consulta de un celular tiene que llevar `where('local', '==', …)`. Hoy lo cumplen la lista (`lista-core.js`, `ITEMS_REF.where('local', …)`) y las ventas de `venta.js`. **No lo cumplen dos consultas:**
  - `venta.js`, `construirCatalogo()`: lee **todo** `fundas_compras` para sugerir modelos, marcando cuáles son «de este local».
  - `lista-core.js`, `buscarRegistro()`: el respaldo para renglones viejos sin `analyticsId` busca por nombre y tipo sin filtrar el local.

  La segunda solo necesita `.where('local', '==', local)`. La primera depende de lo que decidas (pregunta 2).
- **Límite de lecturas por regla:** cada petición puede hacer hasta 10 `exists()`/`get()`. Con `esAdmin()` y `esCelular()` se usan como mucho 3.

## 6. Qué pasa con cada parte

| Parte | Hoy (v6) | Con la sesión por local |
|---|---|---|
| Lista del tianguis (`index.html`) | Sin cuenta | Igual que cualquier local, con su propia liga `index.html#activar=…`. Un celular activado para el tianguis no ve otros locales |
| Lista de cada local (`local.html?id=`) | Sin cuenta | Pide celular activado **de ese local**. Si el `?id=` de la URL no coincide con el local del token: «Este celular está activado para Tianguis», con liga a su lista |
| `venta.html?id=` | Sin cuenta | Igual que la lista: el local sale del token. La sugerencia de modelos depende de la pregunta 2 |
| `global.html`, `admin.html`, Analytics, `migrar.html` | Login de admin | Sin cambios |
| `locales.html` | Sin cuenta | Pide login de admin: es el índice de todas las ligas y un local no lo necesita |
| Catálogos (`catalogo-buytiti/`, `catalogo-myshop/`) y `fundas-lanzadas.html` | Públicos, no leen Firestore | Sin cambios |
| hidrogel-mcp, celinki-api, el conector de la lista (#10) | Cuenta de servicio / Admin SDK | Sin cambios: se saltan las reglas |
| Cambios hechos sin señal | Se suben al volver la señal | Igual, **siempre que la sesión siga vigente al subirlos**. Si revocas un celular con cambios pendientes, esos cambios se rechazan al subir y se pierden. Antes de revocar el celular de alguien que sigue trabajando, conviene pedirle que abra la lista con señal |
| Un celular con la sesión de admin (el tuyo) | Admin | Admin ve y escribe todo, como hoy. Si además quieres usar la lista de un local en tu celular, entras con tu login y no necesitas activarlo |

## 7. Riesgos y cómo quedan

| Riesgo | Qué pasa | Mitigación |
|---|---|---|
| **Celular perdido o robado** | Quien lo tenga ve y edita la lista de ese local, nada más | Revocar en admin.html. Las reglas lo rechazan desde la siguiente petición |
| **Liga reenviada por WhatsApp** | El primero que la abre activa su celular. Los demás ven «esta liga ya no sirve» | Un solo uso, 24 h de vida y el nombre del celular en admin. Si se activó el celular equivocado, revocas y mandas otra |
| **Liga que nunca se abrió** | Caduca a las 24 h | Se ve en admin como «sin usar» o «caducada» y se puede borrar |
| **Alguien abre el sitio sin activar** | Ve la pantalla de «no activado» y la caja para pegar la liga. Las reglas le niegan todo, menos los catálogos públicos | La API key de Firebase sigue siendo pública, como en todo sitio web. Lo que protege son las reglas, y App Check cuando tenga llave |
| **Alguien adivina un código** | 128 bits aleatorios y caducidad de 24 h: no es práctico | `limit_req` en nginx de todos modos |
| **Se borran los datos del navegador** | Se pierde la sesión de ese celular | Se genera otra liga. El dispositivo viejo queda como «activo» hasta revocarlo: admin.html puede enseñar la última vez que se usó si se agrega ese campo (no incluido para no escribir en cada carga) |
| **iPhone: app instalada en inicio** | En iPhone, la app instalada no comparte la sesión con Safari: hay que activar dentro de la app. En Android, la app instalada usa el mismo almacenamiento que Chrome (por confirmar en un celular de los locales) | La pantalla de «no activado» deja pegar la liga dentro de la app |
| **El servicio de la VM se cae** | No se pueden activar celulares nuevos. Los ya activados siguen funcionando, porque la sesión es de Firebase y no pasa por la VM | Healthcheck de Docker, igual que hidrogel-mcp |
| **Se filtra la llave de la cuenta de servicio** | Quien la tenga puede firmar sesiones de cualquier local y leer y escribir Firestore | La llave vive solo en el `.env` de la VM. Si se filtra, se borra en Google Cloud y se crea otra, y todos los celulares siguen activos (la revocación es por documento, no por llave). Con la opción B, esa llave no sirve para el conector |

## 8. Cómo se implementaría (después del 3 de enero)

1. **[1/3] Servicio `/activar`**, con sus pruebas: transacción, códigos usados o caducados, firma del token verificada contra la llave pública. Se prueba contra el emulador de Firestore y de Auth. Claude Code: VM, `.env`, nginx y DNS.
2. **[2/3] Sitio**:
   - admin.html: celulares por local, generar, revocar y renombrar;
   - pantalla de activación y de «no activado» en la lista y en venta.html;
   - las dos consultas de §5 con su `where('local', …)`;
   - `locales.html` con login de admin.

   Todo esto se puede unir **antes** de publicar las reglas v7: con v6 sigue funcionando sin cuenta.
3. **[3/3] Reglas v7**, con pruebas en el emulador: qué puede cada celular, revocado y admin. Se publican en la consola **después** de activar todos los celulares de los locales. Si no, se quedan sin lista ese día.

## Para decidir

1. **¿Dónde vive el servicio?** Recomiendo B, aparte (§4). A, dentro de hidrogel-mcp, es más rápido de montar.
2. **El catálogo de modelos de `venta.html`:** hoy sugiere modelos con las compras de **todos** los locales. ¿Lo dejamos así (cualquier celular activado lee `fundas_compras` de todos) o solo con las del propio local (más cerrado, pero las sugerencias salen más pobres en locales nuevos)?
3. **¿Cuánto dura una liga sin abrir?** Propongo 24 h.
4. **¿`locales.html` pasa a pedir tu login?** Es la página con las ligas de todos los locales y ningún local la necesita.
5. **¿Quieres ver en admin cuándo usó la lista cada celular por última vez?** Cuesta una escritura cada vez que alguien abre la lista. Sin eso, solo ves cuándo se activó.

---

Fuentes:
- Despensa: `web/lista.js` (token en `#t=`, `localStorage`, 401 → pedir liga) y `docs/PLAN.md` §Token.
- Firebase, [Create custom tokens](https://firebase.google.com/docs/auth/admin/create-custom-tokens): claims de un custom token firmado con librería propia, `exp` máximo de 3600 s, nombres reservados, que la sesión sigue después de que caduca el custom token y que solo se verifica que la cuenta de servicio sea del proyecto.
- hidrogel-mcp `src/index.js`: firma RS256 con `crypto.subtle` y la llave de la cuenta de servicio.
- `firestore.rules` v6, `venta.js` (`construirCatalogo`) y `lista-core.js` (`buscarRegistro`, `initLista`).
