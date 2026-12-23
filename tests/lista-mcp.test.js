// Herramientas lista_* del conector (hidrogel-mcp/src/lista*.js), sin Firestore real.
// Correr con: node --test tests/*.test.js
const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const path   = require('node:path');
const app    = require('../modelos.js');

const CSV = fs.readFileSync(path.join(__dirname, '..', 'analytics', 'aliases.csv'), 'utf8');

let L, H;
test.before(async () => {
    L = await import('../hidrogel-mcp/src/lista.js');
    H = await import('../hidrogel-mcp/src/lista-herramientas.js');
});

// ---------- La copia de modelos.js no se separa del original ----------

const NOMBRES = [
    ...CSV.trim().split('\n').slice(1).flatMap(l => l.split(',').map(s => s.trim())),
    '60 fusion', '60 FUSIÓN ', 'guante', 'a58', 'oppo a58', 'op a38', 'x9d', '13 c', 'ip13promax', 'iPhone 15',
    'Samsung A15', 'galaxy s23 fe', 'redmi note 13', 'moto g54', 'honor x8b', 'y9 prime', 'a15 deja 50 5512345678', '',
];

test('modelos: claveNombre, modeloCanonico y marcaDe dan lo mismo que modelos.js', () => {
    const aliasApp = app.parsearAliases(CSV);
    const aliasMcp = L.parsearAliases(CSV);
    assert.deepEqual([...aliasMcp], [...aliasApp]);
    for (const n of NOMBRES) {
        assert.equal(L.claveNombre(n), app.claveNombre(n), n);
        assert.equal(L.modeloCanonico(n, aliasMcp), app.modeloCanonico(n, aliasApp), n);
        assert.equal(L.modeloCanonico(n, aliasMcp, { conAlias: false }), app.modeloCanonico(n, aliasApp, { conAlias: false }), n);
        assert.equal(L.marcaDe(n), app.marcaDe(n), n);
    }
    assert.deepEqual(L.MARCAS, app.MARCAS);
});

test('modelos: las piezas por variante dan lo mismo que modelos.js cuando ya las tiene (PR #9)', t => {
    if (!app.sumarPiezas) return t.skip('modelos.js todavía sin piezas por variante');
    const a = ['Negro', 'Negro', 'Rojo'], b = ['Rojo', 'Azul'];
    assert.deepEqual(L.sumarPiezas(a, b), app.sumarPiezas(a, b));
    assert.deepEqual(L.quitarPiezas(a, ['Negro']), app.quitarPiezas(a, ['Negro']));
    assert.equal(L.textoPiezas(a), app.textoPiezas(a));
});

test('modelos: piezasFundas da lo mismo que modelos.js cuando ya la tiene', t => {
    if (!app.piezasFundas) return t.skip('modelos.js todavía sin piezasFundas');
    for (const p of [{ quantity: 5, colors: ['Negro'] }, { quantity: 4 }, { quantity: 1, colors: ['A', 'B'] }, {}])
        assert.equal(L.piezasFundas(p), app.piezasFundas(p));
});

test('Fundas con piezas sin variante: Sumar y comprar parte no las pierden', () => {
    const sinPastillas = { category: 'Fundas', name: 'a15', quantity: 4, colors: [], fundaTypes: [] };
    assert.equal(L.sumarRenglones(sinPastillas, { ...sinPastillas, quantity: 2 }).quantity, 6);
    const aMano = { category: 'Fundas', name: 'a15', quantity: 5, colors: ['Negro', 'Rojo'], fundaTypes: [] };
    const plan = L.planCompraParcial(aMano, { colores: ['Negro'], tipos: [] });
    assert.equal(plan.restante, 4);
    assert.deepEqual(plan.quedan, { colors: ['Rojo'], fundaTypes: [] });
});

// ---------- Armar el renglón ----------

test('agregar Fundas: piezas por color y tipo, cantidad y marca deducida', () => {
    const p = L.armarProducto({
        local: 'sta', categoria: 'Fundas', nombre: ' a54 ',
        colores: [{ nombre: 'Negro', piezas: 3 }, { nombre: 'Rojo', piezas: 2 }, { nombre: 'Negro' }],
        tipos: [{ nombre: 'Transparente' }],
    });
    assert.deepEqual(p, {
        name: 'a54', price: 0, quantity: 7, category: 'Fundas', type: '',
        colors: ['Negro', 'Negro', 'Negro', 'Negro', 'Rojo', 'Rojo'], fundaTypes: ['Transparente'], marca: 'Samsung',
    });
    // La marca dicha gana; sin reconocer, no se guarda
    assert.equal(L.armarProducto({ local: 'x', categoria: 'Fundas', nombre: 'a58', colores: [{ nombre: 'Rosa' }], marca: 'OPPO' }).marca, 'OPPO');
    assert.equal('marca' in L.armarProducto({ local: 'x', categoria: 'Fundas', nombre: 'guante', colores: [{ nombre: 'Rosa' }] }), false);
});

test('agregar: errores que la app tampoco deja pasar', () => {
    const base = { local: 'x', nombre: 'a15' };
    assert.throws(() => L.armarProducto({ ...base, categoria: 'Fundas' }), /al menos un color o un tipo/);
    assert.throws(() => L.armarProducto({ ...base, categoria: 'Fundas', colores: [{ nombre: 'Verde' }] }), /Color «Verde»/);
    assert.throws(() => L.armarProducto({ ...base, categoria: 'Fundas', colores: [{ nombre: 'Rojo', piezas: 0 }] }), /de 1 en adelante/);
    assert.throws(() => L.armarProducto({ ...base, categoria: 'Micas', cantidad: 2 }), /necesitan tipo/);
    assert.throws(() => L.armarProducto({ ...base, nombre: '13, 14', categoria: 'Micas', tipo: '9D', cantidad: 2 }), /Un modelo por renglón/);
    assert.throws(() => L.armarProducto({ ...base, categoria: 'Hidrogel', tipo: 'brillante', cantidad: 2 }), /Tipo «brillante»/);
    assert.throws(() => L.armarProducto({ ...base, categoria: 'Otros', cantidad: 0 }), /entero de 1 o más/);
    assert.throws(() => L.armarProducto({ ...base, categoria: 'Otros', cantidad: 1, colores: [{ nombre: 'Rojo' }] }), /solo van en Fundas/);
    assert.throws(() => L.armarProducto({ ...base, categoria: 'Cosas', cantidad: 1 }), /Categoría desconocida/);
    assert.throws(() => L.armarProducto({ ...base, nombre: '  ', categoria: 'Otros', cantidad: 1 }), /Falta el nombre/);
});

test('agregar Micas: en un local la 9D va en piezas y se guarda en cajas; en el tianguis no', () => {
    const local = L.armarProducto({ local: 'sta', categoria: 'Micas', nombre: 'a15', tipo: '9D', cantidad: 25 });
    assert.equal(local.quantity, 3);
    assert.equal(local.piezas, 25);
    assert.equal(local.price, 50);   // caja de 10 a $5
    const tianguis = L.armarProducto({ local: 'tianguis', categoria: 'Micas', nombre: 'a15', tipo: '9D', cantidad: 2 });
    assert.equal(tianguis.quantity, 2);
    assert.equal('piezas' in tianguis, false);
    const priv = L.armarProducto({ local: 'sta', categoria: 'Micas', nombre: 'a15', tipo: 'Privacidad', cantidad: 4 },
        { precios: L.aplicarPrecios({ micas: { Privacidad: 15 } }) });
    assert.equal(priv.price, 15);
    assert.equal(L.armarProducto({ local: 'x', categoria: 'Hidrogel', nombre: 'a15', tipo: 'privacidad', cantidad: 1 }).price, 330);
});

// ---------- Registro (datosRegistro) ----------

test('registro de Fundas: mismos campos que lista-core.js y pasa las reglas v6', () => {
    const ahora = new Date('2026-12-01T05:30:00Z');   // 30 nov en México
    const aliasMap = L.parsearAliases(CSV);
    const p = { ...L.armarProducto({ local: 'sta', categoria: 'Fundas', nombre: 'a54', colores: [{ nombre: 'Negro', piezas: 2 }] }), local: 'sta' };
    const d = L.datosRegistro(p, p.quantity, { aliasMap, ahora });
    assert.deepEqual(Object.keys(d).sort(), ['año', 'cantidad', 'colores', 'estado', 'fecha', 'local', 'marca', 'mes',
        'modelo', 'modelo_original', 'precio', 'tipo', 'tipos'].sort());
    assert.equal(d.modelo_original, 'a54');
    assert.equal(d.modelo, L.normalizarNombre('a54', aliasMap));
    assert.equal(d.mes, 11);
    assert.equal(d.año, 2026);
    assert.equal(d.estado, 'pendiente');
    assert.deepEqual(d.colores, ['Negro', 'Negro']);
    L.validarRegistro(d);
});

test('registro de otras categorías: compras lleva categoria; micas_compras no', () => {
    const ahora = new Date();
    const otros = L.datosRegistro({ name: 'cable', category: 'Otros', price: 0, type: '', local: 'x' }, 2, { aliasMap: new Map(), ahora });
    assert.equal(L.specRegistro('Otros').col, 'compras');
    assert.equal(otros.categoria, 'Otros');
    assert.equal(otros.nombre, 'cable');
    const micas = L.datosRegistro({ name: 'a15', category: 'Micas', price: 50, type: '9D', local: 'x' }, 2, { aliasMap: new Map(), ahora });
    assert.equal(L.specRegistro('Micas').col, 'micas_compras');
    assert.equal('categoria' in micas, false);
    L.validarRegistro(otros);
    L.validarRegistro(micas);
});

// ---------- Validación como las reglas v6 ----------

test('validación: campos permitidos, tipos y tamaños', () => {
    const bueno = { name: 'a54', price: 0, quantity: 1, category: 'Fundas', type: '', colors: ['Negro'], fundaTypes: [],
        local: 'sta', comprada: null, creado: Date.now(), analyticsId: 'abc', marca: 'Samsung' };
    L.validarItemNuevo(bueno);
    assert.throws(() => L.validarItemNuevo({ ...bueno, extra: 1 }), /no está permitido/);
    assert.throws(() => L.validarItemNuevo({ ...bueno, name: 'x'.repeat(121) }), /«name»/);
    assert.throws(() => L.validarItemNuevo({ ...bueno, colors: Array(501).fill('Negro') }), /«colors»/);
    assert.throws(() => L.validarItemNuevo({ ...bueno, quantity: '3' }), /«quantity»/);
    const { local, ...sinLocal } = bueno;
    assert.throws(() => L.validarItemNuevo(sinLocal), /falta «local»/);
    // En un cambio solo los campos que la app cambia
    L.validarCambioItem({ quantity: 2, piezas: L.BORRAR, comprada: Date.now() });
    assert.throws(() => L.validarCambioItem({ name: 'otro' }), /no está permitido/);
    assert.throws(() => L.validarRegistro({ estado: 'perdido' }), /«estado»/);
    assert.throws(() => L.validarRegistro({ fecha: '2026-12-01' }), /«fecha»/);
});

// ---------- Repetidos y suma ----------

const funda = (extra = {}) => ({ id: 'f1', name: 'a54', category: 'Fundas', type: '', quantity: 3, price: 0,
    colors: ['Negro', 'Negro', 'Rojo'], fundaTypes: [], local: 'sta', comprada: null, ...extra });

test('repetido: mismo modelo, local, categoría, tipo y marca, sin palomear', () => {
    const aliasMap = L.parsearAliases(CSV);
    const items = [funda(), funda({ id: 'f2', local: 'otro' }), funda({ id: 'f3', comprada: 1 })];
    const nuevo = L.armarProducto({ local: 'sta', categoria: 'Fundas', nombre: 'Samsung A54', colores: [{ nombre: 'Negro' }] });
    assert.equal(L.buscarRepetido(items, nuevo, 'sta', aliasMap)?.id, 'f1');
    assert.equal(L.buscarRepetido(items, { ...nuevo, marca: 'OPPO' }, 'sta', aliasMap), null);
    assert.equal(L.buscarRepetido(items, nuevo, 'otro', aliasMap)?.id, 'f2');
});

test('sumar Fundas junta piezas por variante; cambiosReemplazo como reemplazarRenglon', () => {
    const viejo = funda({ marca: 'Samsung' });
    const nuevo = L.armarProducto({ local: 'sta', categoria: 'Fundas', nombre: 'a54', colores: [{ nombre: 'Negro' }], tipos: [{ nombre: 'Magsafe', piezas: 2 }] });
    const suma = L.sumarRenglones(viejo, nuevo);
    assert.deepEqual(suma.colors, ['Negro', 'Negro', 'Negro', 'Rojo']);
    assert.deepEqual(suma.fundaTypes, ['Magsafe', 'Magsafe']);
    assert.equal(suma.quantity, 6);
    const { item, registro } = L.cambiosReemplazo(viejo, suma);
    assert.equal(item.piezas, L.BORRAR);
    assert.equal(item.marca, 'Samsung');
    assert.deepEqual(registro, { cantidad: 6, precio: 0, colores: suma.colors, tipos: suma.fundaTypes, marca: 'Samsung' });
    // Micas de local: se suman piezas y las cajas salen de ahí
    const micas = L.sumarRenglones({ category: 'Micas', piezas: 8, quantity: 1 }, { category: 'Micas', piezas: 5, quantity: 1 });
    assert.equal(micas.quantity, 2);
    assert.equal(micas.piezas, 13);
});

test('compra parcial: por número o por piezas de cada variante', () => {
    const porNumero = L.planCompraParcial({ quantity: 10 }, 6);
    assert.equal(porNumero.restante, 4);
    const plan = L.planCompraParcial(funda(), { colores: ['Negro'], tipos: [] });
    assert.deepEqual(plan.quedan, { colors: ['Negro', 'Rojo'], fundaTypes: [] });
    assert.equal(plan.cantidad, 1);
    assert.equal(plan.restante, 2);
    assert.throws(() => L.planCompraParcial(funda(), { colores: ['Azul'], tipos: [] }), /no tiene esas piezas: Azul/);
});

test('lista_ver: Fundas por marca, piezas y subtotal solo en el tianguis', () => {
    const items = [
        funda({ id: 'a', name: 'a54', marca: 'Samsung', local: 'tianguis', price: 40 }),
        funda({ id: 'b', name: '60 fusion', local: 'tianguis', colors: ['Azul'], quantity: 1 }),
        funda({ id: 'c', name: 'guante', local: 'tianguis', colors: ['Rosa'], quantity: 1, comprada: 5 }),
        { id: 'd', name: 'a15', category: 'Micas', type: '9D', quantity: 2, price: 50, local: 'tianguis', comprada: null },
    ];
    const texto = L.textoLista(items, { local: 'tianguis', nombreLocal: 'Tianguis' });
    assert.match(texto, /## Micas · 2 piezas · subtotal \$100/);
    assert.match(texto, /## Fundas · 4 piezas · subtotal \$120/);
    assert.match(texto, /Samsung · 3 piezas\n- a54 · 3 · Negro ×2, Rojo · \$40 \[id a\]/);
    assert.match(texto, /Motorola · 1 pieza\n- 60 fusion · 1 · Azul \[id b\]/);
    assert.doesNotMatch(texto, /guante/);
    assert.match(texto, /Total: \$220/);
    const local = L.textoLista(items.map(p => ({ ...p, local: 'sta' })), { local: 'sta', nombreLocal: 'Santa' });
    assert.doesNotMatch(local, /subtotal|Total|\$/);
    assert.equal(L.textoLista([], { local: 'sta', nombreLocal: 'Santa', categoria: 'Fundas' }), 'Santa: no hay nada pendiente en Fundas.');
});

// ---------- Las herramientas de punta a punta, con un Firestore de mentira ----------

function firestoreFalso(inicial = {}) {
    const cols = new Map(Object.entries(inicial).map(([c, docs]) => [c, new Map(Object.entries(docs))]));
    const col  = c => { if (!cols.has(c)) cols.set(c, new Map()); return cols.get(c); };
    const lotes = [];
    return {
        cols, lotes,
        leer: async (c, id) => (col(c).has(id) ? { id, ...structuredClone(col(c).get(id)) } : null),
        todos: async c => [...col(c)].map(([id, d]) => ({ id, ...structuredClone(d) })),
        buscarIguales: async (c, iguales) => [...col(c)]
            .filter(([, d]) => Object.entries(iguales).every(([k, v]) => d[k] === v))
            .map(([id, d]) => ({ id, ...structuredClone(d) })),
        confirmar: async escrituras => {
            // Todo o nada, como :commit
            for (const e of escrituras) {
                if (e.crear && col(e.col).has(e.id)) throw new Error(`ya existe ${e.col}/${e.id}`);
                if (!e.crear && !col(e.col).has(e.id)) throw new Error(`no existe ${e.col}/${e.id}`);
            }
            lotes.push(escrituras);
            for (const { col: c, id, datos, crear } of escrituras) {
                const doc = crear ? {} : col(c).get(id);
                for (const [k, v] of Object.entries(datos)) v === L.BORRAR ? delete doc[k] : (doc[k] = v);
                col(c).set(id, doc);
            }
        },
    };
}

const herramienta = nombre => H.HERRAMIENTAS_LISTA.find(h => h.name === nombre);
const LOCALES = { tianguis: { nombre: 'Tianguis' }, sta: { nombre: 'Santa Gertrudis' }, viejo: { nombre: 'Viejo', activo: false } };

test.beforeEach(() => {
    globalThis.fetch = async () => ({ ok: true, text: async () => CSV });
});

test('lista_locales: solo los activos', async () => {
    const db = firestoreFalso({ locales: LOCALES });
    const texto = await herramienta('lista_locales').ejecutar({}, db);
    assert.match(texto, /Santa Gertrudis \(id sta\)/);
    assert.match(texto, /Tianguis \(id tianguis\) · con precios/);
    assert.doesNotMatch(texto, /Viejo/);
});

test('lista_agregar → lista_agregar otra vez → compra parcial → palomear', async () => {
    const db = firestoreFalso({ locales: LOCALES });
    const agregar = herramienta('lista_agregar'), comprado = herramienta('lista_comprado');

    // 1. Renglón nuevo: renglón + registro pendiente, en un solo lote
    const r1 = await agregar.ejecutar({ local: 'santa gertrudis', categoria: 'Fundas', nombre: 'a54',
        colores: [{ nombre: 'Negro', piezas: 3 }, { nombre: 'Rojo', piezas: 2 }] }, db);
    assert.match(r1, /Anotado en Santa Gertrudis: Fundas · «a54» \(Samsung\) · 5 · Negro ×3, Rojo ×2/);
    const [itemId, item] = [...db.cols.get('items')][0];
    assert.deepEqual(Object.keys(item).sort(), ['analyticsId', 'category', 'colors', 'comprada', 'creado', 'fundaTypes',
        'local', 'marca', 'name', 'price', 'quantity', 'type'].sort());
    assert.equal(item.local, 'sta');
    assert.equal(item.comprada, null);
    const reg = db.cols.get('fundas_compras').get(item.analyticsId);
    assert.equal(reg.estado, 'pendiente');
    assert.equal(reg.cantidad, 5);
    assert.equal(db.lotes[0].length, 2);

    // 2. Mismo modelo: suma al renglón (y a su registro), no duplica
    const r2 = await agregar.ejecutar({ local: 'sta', categoria: 'Fundas', nombre: 'Samsung A54', colores: [{ nombre: 'Negro' }] }, db);
    assert.match(r2, /Ya estaba «a54» pendiente en Santa Gertrudis: le sumé y quedó en 6 · Negro ×4, Rojo ×2/);
    assert.equal(db.cols.get('items').size, 1);
    assert.equal(db.cols.get('items').get(itemId).quantity, 6);
    assert.equal(reg.cantidad, 6);

    // 3. Compra parcial por piezas: registro comprado nuevo y lo que falta sigue pendiente
    await assert.rejects(comprado.ejecutar({ id: itemId, cantidad: 2 }, db), /di qué colores y tipos/);
    const r3 = await comprado.ejecutar({ local: 'sta', nombre: 'a54', colores: [{ nombre: 'Negro', piezas: 2 }] }, db);
    assert.match(r3, /compraste 2, falta Negro ×2, Rojo ×2/);
    const despues = db.cols.get('items').get(itemId);
    assert.deepEqual(despues.colors, ['Negro', 'Negro', 'Rojo', 'Rojo']);
    assert.equal(despues.quantity, 4);
    assert.equal(reg.cantidad, 4);
    const compra = [...db.cols.get('fundas_compras').values()].find(d => d.estado === 'comprado');
    assert.deepEqual(compra.colores, ['Negro', 'Negro']);
    assert.equal(compra.cantidad, 2);
    assert.ok(compra.comprado instanceof Date);

    // 4. Palomear el resto
    const r4 = await comprado.ejecutar({ id: itemId }, db);
    assert.match(r4, /Palomeado: «a54»/);
    assert.equal(typeof db.cols.get('items').get(itemId).comprada, 'number');
    assert.equal(reg.estado, 'comprado');
    assert.equal(reg.cantidad, 4);
    assert.match(await comprado.ejecutar({ id: itemId }, db), /ya estaba palomeado/);

    // Nada se borró: 1 renglón, 2 registros
    assert.equal(db.cols.get('items').size, 1);
    assert.equal(db.cols.get('fundas_compras').size, 2);
});

test('lista_comprado: renglón viejo sin registro → el registro nace comprado; micas por número', async () => {
    const db = firestoreFalso({
        locales: LOCALES,
        items: {
            viejo: { name: '13', category: 'Micas', type: '9D', quantity: 3, price: 50, local: 'tianguis', comprada: null, creado: 1 },
        },
    });
    const comprado = herramienta('lista_comprado');
    const r1 = await comprado.ejecutar({ local: 'tianguis', nombre: 'iPhone 13', cantidad: 1 }, db);
    assert.match(r1, /compraste 1, falta 2/);
    assert.equal(db.cols.get('items').get('viejo').quantity, 2);
    await comprado.ejecutar({ id: 'viejo' }, db);
    const item = db.cols.get('items').get('viejo');
    const regs = [...db.cols.get('micas_compras').values()];
    assert.equal(regs.length, 2);
    assert.ok(regs.every(r => r.estado === 'comprado'));
    assert.ok(db.cols.get('micas_compras').has(item.analyticsId));
});

test('lista_comprado: ambigüedad y local desconocido piden más datos', async () => {
    const db = firestoreFalso({
        locales: LOCALES,
        items: {
            m: { name: 'a15', category: 'Micas', type: '9D', quantity: 1, price: 50, local: 'sta', comprada: null },
            f: { name: 'a15', category: 'Fundas', type: '', quantity: 1, price: 0, colors: ['Rojo'], fundaTypes: [], local: 'sta', comprada: null },
        },
    });
    await assert.rejects(herramienta('lista_comprado').ejecutar({ local: 'sta', nombre: 'a15' }, db), /Hay 2 renglones/);
    await assert.rejects(herramienta('lista_agregar').ejecutar({ local: 'Pachuca', categoria: 'Otros', nombre: 'x', cantidad: 1 }, db), /No encontré el local «Pachuca»/);
    const r = await herramienta('lista_comprado').ejecutar({ local: 'sta', nombre: 'a15', categoria: 'Fundas' }, db);
    assert.match(r, /Palomeado/);
});

// ---------- Precio dicho en el chat (lista_agregar precio, lista_precio) ----------

test('precio: armarProducto lo usa si viene y valida el número', () => {
    const base = { local: 'tianguis', categoria: 'Fundas', nombre: 'x5c', colores: [{ nombre: 'Negro', piezas: 8 }] };
    assert.equal(L.armarProducto(base).price, 0);
    assert.equal(L.armarProducto({ ...base, precio: 25 }).price, 25);
    assert.equal(L.armarProducto({ ...base, precio: 17.555 }).price, 17.56);
    assert.equal(L.armarProducto({ ...base, precio: 0 }).price, 0);
    // En micas el precio dicho gana al de proveedor
    const mica = { local: 'tianguis', categoria: 'Micas', nombre: 'a15', tipo: 'Privacidad', cantidad: 2 };
    assert.equal(L.armarProducto(mica).price, 13);
    assert.equal(L.armarProducto({ ...mica, precio: 15 }).price, 15);
    for (const malo of [-1, Number.NaN, Infinity, '25', L.PRECIO_MAXIMO + 1])
        assert.throws(() => L.armarProducto({ ...base, precio: malo }), /El precio tiene que ser un número/, String(malo));
});

test('lista_agregar con precio: subtotal real en el tianguis y el registro lleva el precio', async () => {
    const db = firestoreFalso({ locales: LOCALES });
    const agregar = herramienta('lista_agregar');
    const r = await agregar.ejecutar({ local: 'tianguis', categoria: 'Fundas', nombre: 'honor x5c',
        colores: [{ nombre: 'Negro', piezas: 5 }], tipos: [{ nombre: 'Transparente', piezas: 3 }], precio: 25 }, db);
    assert.match(r, /Anotado en Tianguis: Fundas · «honor x5c» \(Honor\) · 8 · .* · \$25/);
    const [, item] = [...db.cols.get('items')][0];
    assert.equal(item.price, 25);
    assert.equal(db.cols.get('fundas_compras').get(item.analyticsId).precio, 25);
    const texto = await herramienta('lista_ver').ejecutar({ local: 'tianguis', categoria: 'Fundas' }, db);
    assert.match(texto, /## Fundas · 8 piezas · subtotal \$200/);
    assert.match(texto, /Total: \$200/);
});

test('lista_agregar al sumar: sin precio se queda el que tenía; con precio nuevo lo cambia', async () => {
    const db = firestoreFalso({ locales: LOCALES });
    const agregar = herramienta('lista_agregar');
    const fundas = { local: 'tianguis', categoria: 'Fundas', nombre: 'a54' };
    await agregar.ejecutar({ ...fundas, colores: [{ nombre: 'Negro', piezas: 2 }], precio: 30 }, db);
    const [itemId] = [...db.cols.get('items')][0];
    const regId = db.cols.get('items').get(itemId).analyticsId;

    // Sin precio: antes de este cambio quedaba en 0
    await agregar.ejecutar({ ...fundas, colores: [{ nombre: 'Rojo' }] }, db);
    assert.equal(db.cols.get('items').get(itemId).quantity, 3);
    assert.equal(db.cols.get('items').get(itemId).price, 30);
    assert.equal(db.cols.get('fundas_compras').get(regId).precio, 30);

    // Con precio: gana el nuevo, en el renglón y en el registro
    const r = await agregar.ejecutar({ ...fundas, colores: [{ nombre: 'Rojo' }], precio: 23 }, db);
    assert.match(r, /le sumé y quedó en 4 · Negro ×2, Rojo ×2 · \$23/);
    assert.equal(db.cols.get('items').get(itemId).price, 23);
    assert.equal(db.cols.get('fundas_compras').get(regId).precio, 23);
    assert.equal(db.cols.get('items').size, 1);

    // Micas sin precio dicho conservan el que ya tenían aunque cambie el de proveedor
    const db2 = firestoreFalso({
        locales: LOCALES,
        items: { m: { name: 'a15', category: 'Micas', type: 'Privacidad', quantity: 1, price: 20, local: 'tianguis', comprada: null } },
    });
    await herramienta('lista_agregar').ejecutar({ local: 'tianguis', categoria: 'Micas', nombre: 'a15', tipo: 'Privacidad', cantidad: 2 }, db2);
    assert.equal(db2.cols.get('items').get('m').quantity, 3);
    assert.equal(db2.cols.get('items').get('m').price, 20);
});

test('lista_precio: cambia el renglón y su registro, no toca palomeados ni otros campos', async () => {
    const db = firestoreFalso({ locales: LOCALES });
    await herramienta('lista_agregar').ejecutar({ local: 'tianguis', categoria: 'Fundas', nombre: 'x5c',
        colores: [{ nombre: 'Negro', piezas: 8 }] }, db);
    const [itemId, antes] = [...db.cols.get('items')][0];
    const precio = herramienta('lista_precio');

    const r = await precio.ejecutar({ id: itemId, precio: 25 }, db);
    assert.match(r, /\$0 → \$25 por unidad; 8 × \$25 = \$200/);
    const despues = db.cols.get('items').get(itemId);
    assert.equal(despues.price, 25);
    assert.deepEqual(despues.colors, antes.colors);
    assert.equal(despues.quantity, 8);
    assert.equal(db.cols.get('fundas_compras').get(despues.analyticsId).precio, 25);
    // Solo el precio en el lote (y el registro)
    assert.deepEqual(Object.keys(db.lotes.at(-1)[0].datos), ['price']);

    assert.match(await precio.ejecutar({ id: itemId, precio: 25 }, db), /ya tenía \$25/);
    await assert.rejects(precio.ejecutar({ id: 'nada', precio: 5 }, db), /No existe el renglón nada/);
    await assert.rejects(precio.ejecutar({ id: itemId, precio: -3 }, db), /El precio tiene que ser un número/);

    await herramienta('lista_comprado').ejecutar({ id: itemId }, db);
    await assert.rejects(precio.ejecutar({ id: itemId, precio: 30 }, db), /ya está palomeado/);
    assert.equal(db.cols.get('items').get(itemId).price, 25);

    // Fuera del tianguis avisa que la lista no muestra precios
    const db2 = firestoreFalso({
        locales: LOCALES,
        items: { f: { name: 'a15', category: 'Fundas', type: '', quantity: 2, price: 0, colors: ['Rojo', 'Rojo'], fundaTypes: [], local: 'sta', comprada: null } },
    });
    assert.match(await precio.ejecutar({ id: 'f', precio: 20 }, db2), /no muestra precios/);
});

test('lista_precio y precio aparecen en la descripción y en el esquema', () => {
    const agregar = herramienta('lista_agregar');
    assert.equal(agregar.inputSchema.properties.precio.type, 'number');
    assert.ok(!agregar.inputSchema.required.includes('precio'));
    assert.match(agregar.description, /precio/);
    assert.deepEqual(herramienta('lista_precio').inputSchema.required, ['id', 'precio']);
    assert.match(H.INSTRUCCIONES_LISTA, /lista_precio/);
});
