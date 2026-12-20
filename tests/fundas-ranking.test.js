// Prueba de analytics/fundas-ranking.js (pestaña Fundas de Analytics), con datos ficticios.
// Correr con: node --test tests/*.test.js
const test   = require('node:test');
const assert = require('node:assert/strict');
const {
    SIN_MARCA, SIN_VARIANTE,
    tipoDeFunda, piezasDe, partesDeCompra, textoTop, rankingFundas,
} = require('../analytics/fundas-ranking.js');

const dia = d => new Date(`2026-12-${String(d).padStart(2, '0')}T12:00:00Z`);
const lote  = (modelo, tipo, piezas, marca = '', d = 1) => ({ modelo, conAlias: true, marca, tipo, piezas, fecha: dia(d) });
const venta = (modelo, tipo, piezas, marca = '', d = 10) => ({ modelo, conAlias: true, marca, tipo, piezas, fecha: dia(d) });

test('tipoDeFunda: el mismo tipo repetido no es mixto', () => {
    assert.deepEqual(tipoDeFunda({ tipos: ['Transparente', 'Transparente'] }), { tipo: 'Transparente', mixto: false });
    assert.deepEqual(tipoDeFunda({ tipos: [' Magsafe', 'Magsafe '] }), { tipo: 'Magsafe', mixto: false });
    assert.deepEqual(tipoDeFunda({ tipo: ['Uso rudo', 'Uso rudo'] }), { tipo: 'Uso rudo', mixto: false });
});

test('tipoDeFunda: tipos distintos sí son mixtos; sin tipo no lo es', () => {
    assert.deepEqual(tipoDeFunda({ tipos: ['Transparente', 'Magsafe'] }), { tipo: null, mixto: true });
    assert.deepEqual(tipoDeFunda({ tipos: [] }), { tipo: null, mixto: false });
    assert.deepEqual(tipoDeFunda({ tipos: ['', '  '] }), { tipo: null, mixto: false });
    assert.deepEqual(tipoDeFunda({}), { tipo: null, mixto: false });
});

test('tipoDeFunda: el tipo de texto gana y se recorta', () => {
    assert.deepEqual(tipoDeFunda({ tipo: ' Color ', tipos: ['Magsafe', 'Uso rudo'] }), { tipo: 'Color', mixto: false });
});

test('piezasDe: solo enteros positivos', () => {
    assert.equal(piezasDe({ cantidad: 3 }), 3);
    assert.equal(piezasDe({ cantidad: '4' }), 4);
    assert.equal(piezasDe({ cantidad: 2.6 }), 3);
    for (const cantidad of [0, -2, 'dos', null, undefined]) assert.equal(piezasDe({ cantidad }), 0);
});

test('partesDeCompra: cada variante con sus piezas (×N de la lista)', () => {
    const d = { cantidad: 6, colores: ['Negro', 'Negro', 'Negro', 'Rojo', 'Rojo'], tipos: ['Transparente'] };
    assert.deepEqual(partesDeCompra(d), [
        { tipo: 'Negro', piezas: 3 }, { tipo: 'Rojo', piezas: 2 }, { tipo: 'Transparente', piezas: 1 },
    ]);
});

test('partesDeCompra: las piezas de más quedan como (sin variante), no se pierden', () => {
    assert.deepEqual(partesDeCompra({ cantidad: 6, colores: ['Azul', 'Azul', 'Rosa', 'Rosa'] }), [
        { tipo: 'Azul', piezas: 2 }, { tipo: 'Rosa', piezas: 2 }, { tipo: SIN_VARIANTE, piezas: 2 },
    ]);
    assert.deepEqual(partesDeCompra({ cantidad: 4 }), [{ tipo: SIN_VARIANTE, piezas: 4 }]);
});

test('partesDeCompra: registros de antes (tipo de texto, sin tipos[])', () => {
    assert.deepEqual(partesDeCompra({ cantidad: 2, tipo: 'Magsafe' }), [
        { tipo: 'Magsafe', piezas: 1 }, { tipo: SIN_VARIANTE, piezas: 1 },
    ]);
    assert.deepEqual(partesDeCompra({ cantidad: 1, tipo: 'Magsafe' }), [{ tipo: 'Magsafe', piezas: 1 }]);
});

test('partesDeCompra: cantidad que no sirve → nada', () => {
    assert.deepEqual(partesDeCompra({ cantidad: 0, colores: ['Negro'] }), []);
});

test('textoTop: las primeras con ×N y cuántas más', () => {
    assert.equal(textoTop([['Negro', 12], ['Transparente', 8]]), 'Negro ×12, Transparente ×8');
    assert.equal(textoTop([['Negro', 12], ['Transparente', 8], ['Azul', 3], ['Rojo', 1], ['Rosa', 1]]),
        'Negro ×12, Transparente ×8, Azul ×3 y 2 más');
    assert.equal(textoTop([]), '');
});

test('rankingFundas sin ventas: por compradas, marcas y variantes por modelo', () => {
    const r = rankingFundas([
        lote('a15', 'Negro', 3, 'Samsung'),
        lote('a15', 'Transparente', 5, 'Samsung'),
        lote('a15', 'Negro', 2, 'Samsung', 5),
        lote('16 pro', 'Magsafe', 4, 'iPhone'),
        lote('redmi 13c', 'Uso rudo', 6, 'Xiaomi'),
        lote('guante', SIN_VARIANTE, 9, ''),
    ], []);

    assert.equal(r.conVentas, false);
    assert.equal(r.totalCompradas, 29);
    assert.deepEqual(r.modelos.map(f => [f.modelo, f.compradas]),
        [['a15', 10], ['guante', 9], ['redmi 13c', 6], ['16 pro', 4]]);
    assert.deepEqual(r.modelos[0].variantesCompradas, [['Negro', 5], ['Transparente', 5]]);
    assert.equal(r.modelos[0].marca, 'Samsung');
    assert.equal(r.modelos[1].marca, SIN_MARCA);
    // «Sin marca» al final aunque tenga más piezas que otras marcas
    assert.deepEqual(r.marcas.map(m => [m.marca, m.compradas, m.modelos]),
        [['Samsung', 10, 1], ['Xiaomi', 6, 1], ['iPhone', 4, 1], [SIN_MARCA, 9, 1]]);
});

test('rankingFundas con ventas: por vendidas, a empate por compradas', () => {
    const r = rankingFundas([
        lote('a15', 'Negro', 10, 'Samsung'),
        lote('a16', 'Negro', 2, 'Samsung'),
        lote('16', 'Magsafe', 6, 'iPhone'),
    ], [
        venta('a16', 'Negro', 2, 'Samsung', 9),
        venta('16', 'Magsafe', 2, 'iPhone', 11),
        venta('16', 'Transparente', 1, 'iPhone', 8),
        venta('a15', 'Negro', 2, 'Samsung', 12),
    ]);

    assert.equal(r.conVentas, true);
    assert.equal(r.totalVendidas, 7);
    assert.deepEqual(r.modelos.map(f => [f.modelo, f.vendidas, f.compradas]),
        [['16', 3, 6], ['a15', 2, 10], ['a16', 2, 2]]);
    const dieciseis = r.modelos[0];
    assert.deepEqual(dieciseis.variantesVendidas, [['Magsafe', 2], ['Transparente', 1]]);
    assert.deepEqual(dieciseis.porTipo, { Magsafe: 2, Transparente: 1 });
    assert.equal(dieciseis.ultima.getTime(), dia(11).getTime());
    assert.ok(Math.abs(dieciseis.pct - 3 / 7 * 100) < 1e-9);
    assert.deepEqual(r.marcas.map(m => [m.marca, m.vendidas, m.compradas]),
        [['Samsung', 4, 12], ['iPhone', 3, 6]]);
});

test('rankingFundas: un modelo vendido sin compras en el periodo sale igual', () => {
    const r = rankingFundas([lote('a15', 'Negro', 3, 'Samsung')], [venta('a05', 'Rojo', 1, 'Samsung')]);
    const a05 = r.modelos.find(f => f.modelo === 'a05');
    assert.equal(a05.compradas, 0);
    assert.equal(a05.vendidas, 1);
    assert.deepEqual(a05.variantesCompradas, []);
});

test('rankingFundas: la marca es la que más piezas tiene en el modelo', () => {
    const r = rankingFundas([
        lote('a58', 'Negro', 1, 'OPPO'),
        lote('a58', 'Negro', 4, 'Samsung'),
        lote('a58', 'Negro', 2, ''),
    ], []);
    assert.equal(r.modelos[0].marca, 'Samsung');
    assert.deepEqual(r.marcas.map(m => m.marca), ['Samsung']);
});

test('rankingFundas: «(sin variante)» va al final de su empate', () => {
    const r = rankingFundas([lote('g24', SIN_VARIANTE, 1, 'Motorola'), lote('g24', 'Rojo', 1, 'Motorola'), lote('g24', 'Negro', 2, 'Motorola')], []);
    assert.deepEqual(r.modelos[0].variantesCompradas, [['Negro', 2], ['Rojo', 1], [SIN_VARIANTE, 1]]);
});

test('rankingFundas: vacío', () => {
    assert.deepEqual(rankingFundas([], []), { conVentas: false, totalCompradas: 0, totalVendidas: 0, marcas: [], modelos: [] });
});
