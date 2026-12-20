// Firestore por REST para el respaldo: la cuenta de servicio, leer todo y
// escribir por lotes. Node 24 sin dependencias (fetch y crypto.subtle vienen con
// Node). `fetch` y `esperar` se pasan como parámetros para probarlo sin red.
//
// Los documentos se guardan TAL CUAL los da la API REST (`fields` con
// `timestampValue`, `integerValue`, `doubleValue`, `nullValue`, mapas, arreglos,
// referencias, geopuntos y bytes), así que restaurar devuelve exactamente los
// mismos tipos: una fecha sigue siendo Timestamp y un 2 sigue siendo entero.

'use strict';

const SCOPE      = 'https://www.googleapis.com/auth/datastore';
const URL_TOKEN  = 'https://oauth2.googleapis.com/token';
const PAGINA     = 300;    // documentos por página al leer
const LOTE       = 500;    // límite de escrituras por batchWrite
const REINTENTOS = 4;      // 429 y 5xx: 1 s, 2 s, 4 s, 8 s
const REINTENTABLES = new Set([429, 500, 502, 503, 504]);

const esperarDe = ms => new Promise(r => setTimeout(r, ms));

function base64url(bytes) {
    return Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemABytes(pem) {
    return Buffer.from(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''), 'base64');
}

// La cuenta de servicio sale del JSON de la variable de entorno. Los errores
// nunca llevan la llave: solo dicen qué campo falta.
function leerCuenta(texto) {
    if (!texto) throw new Error('Falta FIREBASE_SERVICE_ACCOUNT (el JSON de la cuenta de servicio).');
    let cuenta;
    try { cuenta = JSON.parse(texto); }
    catch { throw new Error('FIREBASE_SERVICE_ACCOUNT no es un JSON válido.'); }
    for (const campo of ['client_email', 'private_key']) {
        if (!cuenta[campo]) throw new Error(`A FIREBASE_SERVICE_ACCOUNT le falta «${campo}».`);
    }
    return cuenta;
}

// El mismo intercambio que hidrogel-mcp/src/index.js (JWT RS256 → token de
// acceso), con el scope de Datastore, que es el que lee Firestore.
async function pedirToken(cuenta, { fetch = globalThis.fetch, ahora = Date.now } = {}) {
    const t     = Math.floor(ahora() / 1000);
    const texto = obj => base64url(Buffer.from(JSON.stringify(obj)));
    const sinFirma = `${texto({ alg: 'RS256', typ: 'JWT' })}.${texto({
        iss: cuenta.client_email, scope: SCOPE, aud: URL_TOKEN, iat: t, exp: t + 3600,
    })}`;

    const llave = await crypto.subtle.importKey('pkcs8', pemABytes(cuenta.private_key),
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    const firma = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', llave, Buffer.from(sinFirma));

    const resp = await fetch(URL_TOKEN, {
        method:  'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body:    new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion:  `${sinFirma}.${base64url(firma)}`,
        }),
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(`La cuenta de servicio no pudo autenticarse: ${json.error_description || json.error || resp.status}`);
    return { token: json.access_token, expira: ahora() + ((json.expires_in || 3600) - 60) * 1000 };
}

// Cliente de un proyecto. Con `emulador` ("localhost:8080") no pide token: el
// emulador acepta «Bearer owner» y no toca nada real.
function cliente({ proyecto, cuenta, emulador, fetch = globalThis.fetch, esperar = esperarDe, ahora = Date.now }) {
    if (!proyecto) throw new Error('Falta el id del proyecto de Firebase.');
    const raiz = emulador ? `http://${emulador}/v1` : 'https://firestore.googleapis.com/v1';
    const db   = `projects/${proyecto}/databases/(default)`;
    const docs = `${raiz}/${db}/documents`;
    let credencial = null;

    async function autorizacion() {
        if (emulador) return 'Bearer owner';
        if (!cuenta) throw new Error('Sin cuenta de servicio no se puede leer Firestore real.');
        if (!credencial || ahora() >= credencial.expira) credencial = await pedirToken(cuenta, { fetch, ahora });
        return `Bearer ${credencial.token}`;
    }

    async function llamar(url, init = {}) {
        for (let intento = 0; ; intento++) {
            const resp = await fetch(url, {
                ...init,
                headers: { 'content-type': 'application/json', authorization: await autorizacion() },
            });
            if (resp.ok) return resp.json();
            if (REINTENTABLES.has(resp.status) && intento < REINTENTOS) {
                await esperar(1000 * 2 ** intento);
                continue;
            }
            const json = await resp.json().catch(() => ({}));
            const msg  = json?.error?.message || resp.statusText || 'sin detalle';
            throw new Error(resp.status === 403
                ? `Firestore negó el acceso (${msg}). La cuenta necesita el rol Cloud Datastore Viewer (respaldo) o User (restaurar).`
                : `Firestore ${resp.status}: ${msg}`);
        }
    }

    return {
        proyecto,
        // Las colecciones de nivel superior, todas las páginas
        async listarColecciones() {
            const ids = [];
            let pageToken;
            do {
                const r = await llamar(`${docs}:listCollectionIds`, {
                    method: 'POST',
                    body:   JSON.stringify({ pageSize: PAGINA, ...(pageToken && { pageToken }) }),
                });
                ids.push(...(r.collectionIds || []));
                pageToken = r.nextPageToken;
            } while (pageToken);
            return ids.sort();
        },

        // Todos los documentos de una colección, en el formato de la API
        async listarDocumentos(coleccion) {
            const lista = [];
            let pageToken;
            do {
                const q = new URLSearchParams({ pageSize: String(PAGINA), ...(pageToken && { pageToken }) });
                const r = await llamar(`${docs}/${encodeURIComponent(coleccion)}?${q}`);
                lista.push(...(r.documents || []));
                pageToken = r.nextPageToken;
            } while (pageToken);
            return lista;
        },

        // Escribe documentos completos ({ ruta, fields }) en lotes de 500.
        // Cada lote es atómico por escritura, no en conjunto: si uno falla se
        // dice cuál y se detiene, para no dejar media restauración sin aviso.
        async escribir(documentos, { alAvanzar = () => {} } = {}) {
            let hechos = 0;
            for (let i = 0; i < documentos.length; i += LOTE) {
                const trozo  = documentos.slice(i, i + LOTE);
                const writes = trozo.map(d => ({ update: { name: `${db}/documents/${d.ruta}`, fields: d.fields || {} } }));
                const r = await llamar(`${docs}:batchWrite`, { method: 'POST', body: JSON.stringify({ writes }) });
                const fallo = (r.status || []).findIndex(s => s && s.code);
                if (fallo >= 0) throw new Error(`No se pudo escribir ${trozo[fallo].ruta}: ${r.status[fallo].message || r.status[fallo].code}`);
                hechos += trozo.length;
                alAvanzar(hechos);
            }
            return hechos;
        },
    };
}

// «projects/p/databases/(default)/documents/items/abc» → «items/abc»
function rutaRelativa(name) {
    const i = name.indexOf('/documents/');
    if (i < 0) throw new Error(`Nombre de documento inesperado: ${name}`);
    return name.slice(i + '/documents/'.length);
}

module.exports = { leerCuenta, pedirToken, cliente, rutaRelativa, PAGINA, LOTE };
