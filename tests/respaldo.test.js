// Prueba de respaldo/ (respaldo diario de Firestore) con un fetch simulado: sin red ni
// proyecto real. Correr con: node --test tests/*.test.js
const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const os     = require('node:os');
const path   = require('node:path');
const crypto = require('node:crypto');
const { Readable, Writable } = require('node:stream');

const { leerCuenta, pedirToken, cliente, rutaRelativa } = require('../respaldo/firestore.js');
const { exportar, empacar, fechaLocal, archivoDe } = require('../respaldo/respaldar.js');
const { leerOpciones, leerRespaldo, validar, fraseDeConfirmacion, confirmar, restaurar } = require('../respaldo/restaurar.js');

// Una llave de prueba hecha aquí mismo: nunca una real
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const CUENTA = {
    project_id:   'demo-accesorios',
    client_email: 'respaldo@demo-accesorios.iam.gserviceaccount.com',
    private_key:  privateKey.export({ type: 'pkcs8', format: 'pem' }),
};
const MARCA_LLAVE = CUENTA.private_key.split('\n')[1].slice(0, 24);   // un pedazo para buscarlo en los mensajes

const PROYECTO = 'demo-accesorios';
const DOCS = `projects/${PROYECTO}/databases/(default)/documents`;

const respuesta = (status, cuerpo) => ({
    ok: status >= 200 && status < 300, status, statusText: `HTTP ${status}`,
    json: async () => cuerpo,
});

// Un Firestore de mentira con colecciones y paginación de 2 en 2
function firestoreFalso(datos, { fallas = {}, pagina = 2 } = {}) {
    const llamadas = [];
    const escrito  = [];
    const fetch = async (url, init = {}) => {
        llamadas.push({ url, init });
        if (url === 'https://oauth2.googleapis.com/token') return respuesta(200, { access_token: 'tok-1', expires_in: 3600 });
        const u = new URL(url);
        const clave = `${init.method || 'GET'} ${u.pathname}`;
        if (fallas[clave] && fallas[clave].length) return respuesta(fallas[clave].shift(), { error: { message: 'falla simulada' } });

        if (u.pathname.endsWith(':listCollectionIds')) {
            const { pageToken } = JSON.parse(init.body);
            const ids = Object.keys(datos);
            const desde = Number(pageToken || 0);
            const fin = desde + pagina;
            return respuesta(200, { collectionIds: ids.slice(desde, fin), ...(fin < ids.length && { nextPageToken: String(fin) }) });
        }
        if (u.pathname.endsWith(':batchWrite')) {
            const { writes } = JSON.parse(init.body);
            escrito.push(writes);
            return respuesta(200, { writeResults: writes.map(() => ({})), status: writes.map(() => ({})) });
        }
        const col = decodeURIComponent(u.pathname.split('/documents/')[1]);
        const docs = datos[col] || [];
        const desde = Number(u.searchParams.get('pageToken') || 0);
        const fin = desde + pagina;
        return respuesta(200, {
            documents: docs.slice(desde, fin).map(([id, fields]) => ({
                name: `${DOCS}/${col}/${id}`, fields, createTime: '2026-12-01T00:00:00Z', updateTime: '2026-12-02T00:00:00Z',
            })),
            ...(fin < docs.length && { nextPageToken: String(fin) }),
        });
    };
    return { fetch, llamadas, escrito };
}

const DATOS = {
    items: [
        ['a1', { name: { stringValue: 'a15' }, quantity: { integerValue: '4' }, price: { doubleValue: 35.5 },
                 creado: { timestampValue: '2026-12-19T15:04:05.123456Z' }, nota: { nullValue: null },
                 colors: { arrayValue: { values: [{ stringValue: 'Negro' }, { stringValue: 'Negro' }] } },
                 extra: { mapValue: { fields: { ok: { booleanValue: true } } } } }],
        ['a2', { name: { stringValue: '16 pro' } }],
        ['a3', { name: { stringValue: 'x9d' } }],
    ],
    fundas_compras: [['f1', { cantidad: { integerValue: '3' } }]],
    fundas_ventas:  [],
    locales: [['tianguis', { nombre: { stringValue: 'Tianguis' } }], ['santa', { nombre: { stringValue: 'Santa Gertrudis' } }]],
    'raro/nombre': [],
};

const sinEspera = async () => {};
const tmpdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'respaldo-test-'));

test('leerCuenta: errores claros y sin la llave', () => {
    assert.throws(() => leerCuenta(''), /Falta FIREBASE_SERVICE_ACCOUNT/);
    assert.throws(() => leerCuenta('{no es json'), /no es un JSON válido/);
    assert.throws(() => leerCuenta(JSON.stringify({ private_key: CUENTA.private_key })), /client_email/);
    try { leerCuenta(JSON.stringify({ client_email: 'x' })); } catch (e) { assert.ok(!e.message.includes(MARCA_LLAVE)); }
    assert.equal(leerCuenta(JSON.stringify(CUENTA)).client_email, CUENTA.client_email);
});

test('pedirToken: JWT RS256 válido con el scope de Datastore', async () => {
    let cuerpo;
    const fetch = async (url, init) => { cuerpo = init.body; return respuesta(200, { access_token: 'tok', expires_in: 3600 }); };
    const r = await pedirToken(CUENTA, { fetch, ahora: () => 1_766_000_000_000 });
    assert.equal(r.token, 'tok');
    const assertion = new URLSearchParams(cuerpo.toString()).get('assertion');
    const [h, p, firma] = assertion.split('.');
    const payload = JSON.parse(Buffer.from(p, 'base64url'));
    assert.equal(payload.scope, 'https://www.googleapis.com/auth/datastore');
    assert.equal(payload.iss, CUENTA.client_email);
    assert.equal(payload.exp - payload.iat, 3600);
    assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), publicKey, Buffer.from(firma, 'base64url')));
    assert.ok(!cuerpo.toString().includes(MARCA_LLAVE));
});

test('pedirToken: si Google lo rechaza, el error no trae la llave', async () => {
    const fetch = async () => respuesta(400, { error: 'invalid_grant', error_description: 'Invalid JWT Signature.' });
    await assert.rejects(pedirToken(CUENTA, { fetch }), e => /Invalid JWT Signature/.test(e.message) && !e.message.includes(MARCA_LLAVE));
});

test('listarColecciones y listarDocumentos siguen todas las páginas', async () => {
    const f = firestoreFalso(DATOS);
    const db = cliente({ proyecto: PROYECTO, cuenta: CUENTA, fetch: f.fetch, esperar: sinEspera });
    assert.deepEqual(await db.listarColecciones(), ['fundas_compras', 'fundas_ventas', 'items', 'locales', 'raro/nombre']);
    const items = await db.listarDocumentos('items');
    assert.deepEqual(items.map(d => rutaRelativa(d.name)), ['items/a1', 'items/a2', 'items/a3']);
    // Un solo token para todas las llamadas
    assert.equal(f.llamadas.filter(l => l.url.includes('oauth2')).length, 1);
    assert.ok(f.llamadas.filter(l => !l.url.includes('oauth2')).every(l => l.init.headers.authorization === 'Bearer tok-1'));
});

test('reintenta 503 y 429 con espera creciente, y luego sigue', async () => {
    const esperas = [];
    const f = firestoreFalso(DATOS, { fallas: { [`GET /v1/${DOCS}/locales`]: [503, 429] } });
    const db = cliente({ proyecto: PROYECTO, cuenta: CUENTA, fetch: f.fetch, esperar: async ms => esperas.push(ms) });
    assert.equal((await db.listarDocumentos('locales')).length, 2);
    assert.deepEqual(esperas, [1000, 2000]);
});

test('se rinde tras 4 reintentos', async () => {
    const f = firestoreFalso(DATOS, { fallas: { [`GET /v1/${DOCS}/locales`]: [500, 500, 500, 500, 500] } });
    const db = cliente({ proyecto: PROYECTO, cuenta: CUENTA, fetch: f.fetch, esperar: sinEspera });
    await assert.rejects(db.listarDocumentos('locales'), /Firestore 500/);
});

test('un 403 dice qué rol falta y no reintenta', async () => {
    const f = firestoreFalso(DATOS, { fallas: { [`POST /v1/${DOCS}:listCollectionIds`]: [403] } });
    const db = cliente({ proyecto: PROYECTO, cuenta: CUENTA, fetch: f.fetch, esperar: sinEspera });
    await assert.rejects(db.listarColecciones(), /Cloud Datastore Viewer/);
});

test('exportar + empacar: un JSON por colección con los tipos tal cual', async () => {
    const dir = tmpdir();
    try {
        const f = firestoreFalso(DATOS);
        const db = cliente({ proyecto: PROYECTO, cuenta: CUENTA, fetch: f.fetch, esperar: sinEspera });
        const carpeta = path.join(dir, 'respaldo-firestore-2026-12-19');
        const m = await exportar(db, carpeta, { ahora: new Date('2026-12-19T09:00:00Z') });
        assert.deepEqual(Object.fromEntries(Object.entries(m.colecciones).map(([k, v]) => [k, v.documentos])),
            { fundas_compras: 1, fundas_ventas: 0, items: 3, locales: 2, 'raro/nombre': 0 });
        assert.equal(m.colecciones['raro/nombre'].archivo, 'raro%2Fnombre.json');

        const paquete = empacar(carpeta);
        assert.ok(paquete.endsWith('respaldo-firestore-2026-12-19.tar.gz'));
        assert.ok(!fs.existsSync(carpeta), 'la carpeta en claro se borra');
        assert.ok(!fs.readFileSync(paquete).toString('latin1').includes(MARCA_LLAVE));

        const { manifiesto, colecciones } = leerRespaldo(paquete);
        assert.equal(manifiesto.proyecto, PROYECTO);
        const a1 = colecciones.items.find(d => d.ruta === 'items/a1');
        assert.deepEqual(a1.fields, DATOS.items[0][1]);   // Timestamp con microsegundos, entero como texto, null, mapas…
        assert.equal(a1.fields.quantity.integerValue, '4');
        assert.equal(a1.fields.creado.timestampValue, '2026-12-19T15:04:05.123456Z');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('exportar: sin colecciones no deja un respaldo vacío', async () => {
    const dir = tmpdir();
    try {
        const db = cliente({ proyecto: PROYECTO, cuenta: CUENTA, fetch: firestoreFalso({}).fetch, esperar: sinEspera });
        await assert.rejects(exportar(db, path.join(dir, 'x')), /ninguna colección/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('fechaLocal: el día en Ciudad de México, no en UTC', () => {
    assert.equal(fechaLocal(new Date('2026-12-20T03:30:00Z'), 'America/Mexico_City'), '2026-12-19');
    assert.equal(fechaLocal(new Date('2026-12-20T03:30:00Z'), 'UTC'), '2026-12-20');
    assert.equal(archivoDe('items'), 'items.json');
});

test('leerOpciones: --proyecto es obligatorio', () => {
    assert.throws(() => leerOpciones(['r.tar.gz']), /Falta --proyecto/);
    assert.throws(() => leerOpciones(['--proyecto', 'p']), /Falta el archivo/);
    assert.throws(() => leerOpciones(['r.tar.gz', '--proyecto']), /le falta su valor/);
    assert.throws(() => leerOpciones(['r.tar.gz', '--proyecto', 'p', '--borrar-todo']), /desconocida/);
    assert.deepEqual(leerOpciones(['r.tar.gz', '--proyecto', 'p', '--colecciones', 'items, locales', '--emulador', 'localhost:8080']),
        { archivo: 'r.tar.gz', colecciones: ['items', 'locales'], proyecto: 'p', emulador: 'localhost:8080' });
});

test('validar: nunca a producción sin --sobre-produccion', () => {
    const m = { proyecto: PROYECTO };
    const cols = { items: [], locales: [] };
    assert.throws(() => validar({ proyecto: PROYECTO }, m, cols), /producción/);
    assert.deepEqual(validar({ proyecto: PROYECTO, sobreProduccion: true }, m, cols), ['items', 'locales']);
    assert.deepEqual(validar({ proyecto: PROYECTO, emulador: 'localhost:8080' }, m, cols), ['items', 'locales']);  // el emulador no es producción
    assert.deepEqual(validar({ proyecto: 'demo-pruebas', colecciones: ['items'] }, m, cols), ['items']);
    assert.throws(() => validar({ proyecto: 'demo-pruebas', colecciones: ['ventas'] }, m, cols), /no trae: ventas/);
});

test('confirmar: hay que escribir el proyecto; sobre producción, «RESTAURAR <id>» a mano', async () => {
    const pregunta = texto => ({ entrada: Readable.from([`${texto}\n`]), salida: new Writable({ write: (c, e, cb) => cb() }) });
    const m = { proyecto: PROYECTO };
    await confirmar({ proyecto: 'demo-pruebas' }, fraseDeConfirmacion({ proyecto: 'demo-pruebas' }, m), pregunta('demo-pruebas'));
    await assert.rejects(confirmar({ proyecto: 'demo-pruebas' }, 'demo-pruebas', pregunta('si')), /No coincide/);
    await confirmar({ proyecto: 'demo-pruebas', confirmo: 'demo-pruebas' }, 'demo-pruebas');
    await assert.rejects(confirmar({ proyecto: 'demo-pruebas', confirmo: 'otro' }, 'demo-pruebas'), /no coincide/);

    const prod = { proyecto: PROYECTO, sobreProduccion: true };
    assert.equal(fraseDeConfirmacion(prod, m), `RESTAURAR ${PROYECTO}`);
    await assert.rejects(confirmar({ ...prod, confirmo: PROYECTO }, `RESTAURAR ${PROYECTO}`), /a mano/);
    await confirmar(prod, `RESTAURAR ${PROYECTO}`, pregunta(`RESTAURAR ${PROYECTO}`));
});

test('restaurar: documentos completos con sus tipos, en lotes de 500, al proyecto destino', async () => {
    const f = firestoreFalso({});
    const db = cliente({ proyecto: 'demo-pruebas', emulador: 'localhost:8080', fetch: f.fetch, esperar: sinEspera });
    const muchos = Array.from({ length: 1201 }, (_, i) => ({ ruta: `items/d${i}`, fields: { n: { integerValue: String(i) } } }));
    const cols = { items: muchos, locales: [{ ruta: 'locales/tianguis', fields: DATOS.locales[0][1] }] };
    const total = await restaurar(db, cols, ['items', 'locales']);
    assert.equal(total, 1202);
    assert.deepEqual(f.escrito.map(w => w.length), [500, 500, 201, 1]);
    const primera = f.escrito[0][0].update;
    assert.equal(primera.name, 'projects/demo-pruebas/databases/(default)/documents/items/d0');
    assert.deepEqual(primera.fields, { n: { integerValue: '0' } });
    // El emulador no pide token: nunca toca oauth2
    assert.ok(f.llamadas.every(l => l.url.startsWith('http://localhost:8080/v1/') && l.init.headers.authorization === 'Bearer owner'));
});

test('restaurar: si una escritura falla, dice cuál y se detiene', async () => {
    const fetch = async (url, init) => {
        const { writes } = JSON.parse(init.body);
        return respuesta(200, { status: writes.map((w, i) => (i === 1 ? { code: 9, message: 'FAILED_PRECONDITION' } : {})) });
    };
    const db = cliente({ proyecto: 'demo-pruebas', emulador: 'localhost:8080', fetch, esperar: sinEspera });
    const cols = { items: [{ ruta: 'items/a', fields: {} }, { ruta: 'items/b', fields: {} }] };
    await assert.rejects(restaurar(db, cols, ['items']), /items\/b: FAILED_PRECONDITION/);
});
