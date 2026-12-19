// cotizaciones_hidrogel (hidrogel-mcp/src/cotizaciones.js), con datos ficticios.
// Correr con: node --test tests/*.test.js
const test   = require('node:test');
const assert = require('node:assert/strict');

let C, core;
test.before(async () => {
    C    = await import('../hidrogel-mcp/src/cotizaciones.js');
    core = await import('../analytics/hidrogel-core.js');
});

const f = s => new Date(s);
const AHORA = f('2026-12-19T20:00:00Z');

// Pedido de 100 NT68 (HD) que llegó el 1 dic; después se cotizaron 110 HD vigentes
const pedidos = [
    { id: 'p1', fecha: f('2026-11-20T18:00:00Z'), llegada: f('2026-12-01T18:00:00Z'), estado: 'llegado', items: { NT68: 100, NT69: 80 }, piezas: 180 },
];
const venta = (id, fecha, lineas, extra = {}) => ({ id, fecha: f(fecha), cliente: `Cliente ${id}`, lineas, ...extra });
const ventas = [
    venta('v0', '2026-11-25T18:00:00Z', [{ tipo: 'HD', cantidad: 30, precio: 12 }]),               // antes de la llegada: no cuenta
    venta('v1', '2026-12-02T17:00:00Z', [{ tipo: 'HD', cantidad: 60, precio: 12 }, { tipo: 'Matte', cantidad: 5, precio: 12 }]),
    venta('v2', '2026-12-10T21:30:00Z', [{ tipo: 'HD', cantidad: 50, precio: 12 }]),
    venta('v3', '2026-12-11T16:00:00Z', [{ tipo: 'HD', cantidad: 30, precio: 12 }], { anulada: true }),
    venta('v4', '2026-12-12T16:00:00Z', [{ tipo: 'Matte', cantidad: 20, precio: 12 }]),
];

test('hoja NT68: lista sus cotizaciones desde la llegada y el cuadre no cuadra por 10', () => {
    const t = C.armarCotizaciones({ ventas, pedidos, hoja: 'nt68', ahora: AHORA });
    assert.match(t, /^Cuadre de NT68 \(HD\):\n- Había: 100/);   // lo importante primero
    assert.match(t, /\nCotizaciones con NT68 \(HD\) del 1 dic 2026 al 19 dic 2026 \(desde la llegada del pedido del 1 dic 2026/);
    assert.doesNotMatch(t, /\[id v0\]/);   // antes de la llegada
    assert.doesNotMatch(t, /\[id v4\]/);   // solo Matte
    assert.match(t, /2 dic 2026 11:00 · Cliente v1 · 60 HD, 5 Matte · 60 de la hoja · \$780 \[id v1\]/);
    assert.match(t, /Cliente v3 · 30 HD · 30 de la hoja · \$360 · ANULADA \(no cuenta\) \[id v3\]/);
    assert.match(t, /Total: 2 cotizaciones vigentes, 110 pzs de esa hoja \(más 1 anulada\)/);
    assert.match(t, /- Había: 100 \(pedido que llegó el 1 dic 2026: 100\)/);
    assert.match(t, /- Vendidas desde entonces: 110/);
    assert.match(t, /- Diferencia: -10 → NO CUADRA, se vendieron 10 de más/);
    assert.match(t, /anúlalas tú, o registra un conteo físico/);
});

test('el cuadre es el mismo que da sugerirPedido (no se recalcula aparte)', () => {
    const s = core.sugerirPedido({ ventas, pedidos, ahora: AHORA });
    const nt68 = s.hojas.find(h => h.sku === 'NT68').existencia;
    const t = C.armarCotizaciones({ ventas, pedidos, hoja: 'NT68', ahora: AHORA });
    assert.match(t, new RegExp(`Vendidas desde entonces: ${nt68.vendido}\\b`));
    assert.match(t, new RegExp(`Diferencia: ${nt68.queda} `));
});

test('con conteo, la ventana y el cuadre parten del conteo', () => {
    const conteos = [{ fecha: f('2026-12-11T00:00:00Z'), sku: 'NT68', piezas: 40 }];
    const t = C.armarCotizaciones({ ventas, pedidos, conteos, hoja: 'NT68', ahora: AHORA });
    assert.match(t, /desde el conteo del 10 dic 2026/);
    assert.doesNotMatch(t, /\[id v1\]/);
    assert.match(t, /- Había: 40 \(conteo del 10 dic 2026: 40\)/);
    assert.match(t, /- Diferencia: quedan 40/);   // v3 está anulada
    assert.doesNotMatch(t, /NO CUADRA/);
});

test('por tipo, sin acentos ni mayúsculas, encuentra la hoja', () => {
    assert.equal(C.buscarProducto({ tipo: 'hd' }).clave, 'NT68');
    assert.equal(C.buscarProducto({ tipo: 'privacidad matte' }).clave, 'AG-12');
    assert.equal(C.buscarProducto({ tipo: 'Blue Ray' }).clave, 'blue-ray');
    assert.equal(C.buscarProducto({}), null);
    assert.throws(() => C.buscarProducto({ hoja: 'NT99' }), /No conozco la hoja «NT99»/);
    assert.throws(() => C.buscarProducto({ tipo: 'brillante' }), /No conozco el tipo «brillante»/);
});

test('sin hoja: todas desde el último pedido y aviso de qué no cuadra', () => {
    const t = C.armarCotizaciones({ ventas, pedidos, ahora: AHORA });
    assert.match(t, /del 20 nov 2026 al 19 dic 2026 \(desde el último pedido a KASR\)/);
    assert.match(t, /\[id v0\]/);
    assert.match(t, /\[id v4\]/);
    assert.match(t, /Total: 4 cotizaciones vigentes, 165 pzs \(más 1 anulada\)/);
    assert.match(t, /⚠ No cuadra: NT68\./);
    assert.doesNotMatch(t, /Cuadre de/);
});

test('desde y hasta recortan la lista; el cuadre se aclara que no cambia', () => {
    const t = C.armarCotizaciones({ ventas, pedidos, hoja: 'NT68', desde: '2026-12-10', hasta: '2026-12-10', ahora: AHORA });
    assert.match(t, /del 10 dic 2026 al 10 dic 2026:/);
    assert.match(t, /\[id v2\]/);
    assert.doesNotMatch(t, /\[id v1\]|\[id v3\]/);
    assert.match(t, /El cuadre siempre cuenta desde el último conteo o llegada/);
    assert.throws(() => C.armarCotizaciones({ ventas, pedidos, desde: 'ayer', ahora: AHORA }), /Fecha inválida/);
});

test('sin pedidos ni conteo: lo dice en vez de inventar el cuadre', () => {
    const t = C.armarCotizaciones({ ventas: [], pedidos: [], hoja: 'NT69', ahora: AHORA });
    assert.match(t, /\(ninguna\)/);
    assert.match(t, /Total: 0 cotizaciones vigentes, 0 pzs de esa hoja\./);
    assert.match(t, /NT69 \(Matte\): sin conteo ni pedido que haya llegado/);
});

test('pedido en camino: no cuenta en lo que había, se muestra aparte', () => {
    const conCamino = [...pedidos, { id: 'p2', fecha: f('2026-12-15T18:00:00Z'), estado: 'en_camino', items: { NT68: 200 } }];
    const t = C.armarCotizaciones({ ventas, pedidos: conCamino, hoja: 'NT68', ahora: AHORA });
    assert.match(t, /- Había: 100 /);
    assert.match(t, /- En camino \(no cuenta en la diferencia\): 200/);
});

test('muchas cotizaciones: se corta en el máximo y dice cuántas faltan', () => {
    const muchas = Array.from({ length: C.MAX_COTIZACIONES + 5 }, (_, i) =>
        venta(`m${i}`, `2026-12-0${2 + (i % 7)}T18:00:00Z`, [{ tipo: 'HD', cantidad: 1, precio: 12 }]));
    const t = C.armarCotizaciones({ ventas: muchas, pedidos, hoja: 'NT68', ahora: AHORA });
    assert.equal((t.match(/\[id m/g) || []).length, C.MAX_COTIZACIONES);
    assert.match(t, /… y 5 más\. Acorta las fechas/);
    assert.match(t, /Total: 155 cotizaciones vigentes/);
});

test('ejecutar solo lee: con un Firestore que solo sabe consultar', async () => {
    const leidas = [];
    const db = {
        consultar: async (col, { desde } = {}) => {
            leidas.push(col);
            if (col === 'hidrogel_pedidos') return pedidos;
            if (col === 'hidrogel_ventas') return ventas.filter(v => !desde || v.fecha >= desde);
            if (col === 'hidrogel_conteos') throw new Error('permiso denegado');
            return [];
        },
        // Cualquier escritura rompe la prueba
        agregar:    () => { throw new Error('no debe escribir'); },
        actualizar: () => { throw new Error('no debe escribir'); },
        confirmar:  () => { throw new Error('no debe escribir'); },
    };
    const t = await C.HERRAMIENTA_COTIZACIONES.ejecutar({ hoja: 'NT68' }, db);
    assert.match(t, /NO CUADRA/);
    assert.match(t, /No pude leer los conteos o las compras/);
    assert.deepEqual([...new Set(leidas)].sort(), ['hidrogel_compras', 'hidrogel_conteos', 'hidrogel_pedidos', 'hidrogel_ventas']);
    await assert.rejects(C.HERRAMIENTA_COTIZACIONES.ejecutar({ hoja: 'XX' }, db), /No conozco la hoja/);
});
