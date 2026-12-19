// Prueba de MARCAS, marcaDe y marcaEfectiva (modelos.js). Correr con: node --test tests/*.test.js
const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const path   = require('node:path');
const { MARCAS, marcaDe, marcaEfectiva, renglonesIdenticos } = require('../modelos.js');

test('MARCAS: orden decidido, «Otra» al final', () => {
    assert.deepEqual(MARCAS, ['Samsung', 'iPhone', 'Xiaomi', 'Motorola', 'OPPO', 'Honor', 'Huawei', 'Otra']);
});

test('marcaDe: modelos de la propuesta', () => {
    const casos = {
        '60 fusion': 'Motorola',
        'x9d': 'Honor', 'X9D': 'Honor',
        'a27': 'Samsung', 'a56': 'Samsung', 'a16': 'Samsung', 's26 fe': 'Samsung',
        '13 c': 'Xiaomi', '13c': 'Xiaomi',
        'a58': 'Samsung',   // convención de modelos.js: una OPPO se anota «oppo a58»
        'guante': null,
    };
    for (const [nombre, marca] of Object.entries(casos))
        assert.equal(marcaDe(nombre), marca, nombre);
});

test('marcaDe: claves de aliases.csv', () => {
    const casos = {
        'iphone 15': 'iPhone', '15': 'iPhone', '13pm': 'iPhone', 'xr': 'iPhone', '8+': 'iPhone',
        'samsung a15': 'Samsung', 'galaxy a15': 'Samsung',
        'redmi note 14': 'Xiaomi', 'note 13 pro': 'Xiaomi', '12c/10c': 'Xiaomi',
        'moto g85': 'Motorola', 'g9play': 'Motorola', 'e6i': 'Motorola', 'g35/g75': 'Motorola',
        'op a38': 'OPPO', 'oppo a58': 'OPPO', 'reno 13': 'OPPO',
        'honor 90': 'Honor', 'x8b': 'Honor',
        'y9s': 'Huawei', 'p30 lite': 'Huawei',
    };
    for (const [nombre, marca] of Object.entries(casos))
        assert.equal(marcaDe(nombre), marca, nombre);
});

test('marcaDe: casi todo aliases.csv cae en su marca', () => {
    const csv  = fs.readFileSync(path.join(__dirname, '..', 'analytics', 'aliases.csv'), 'utf8');
    const filas = csv.trim().split('\n').slice(1).map(l => l.split(',').map(s => s.trim()))
        // «Redmi Note 9/Samsung A11» mezcla dos marcas
        .filter(([, nombre]) => !nombre.includes('/Samsung'));
    const esperada = n => n.startsWith('iPhone') ? 'iPhone' : n.startsWith('Reno') ? 'OPPO' : n.split(' ')[0];
    const fallas = filas.filter(([alias, nombre]) => marcaDe(alias) !== esperada(nombre));
    // Las únicas fallas conocidas: OPPO sin prefijo («a58», «a40», que por
    // convención son Samsung) y una nota pegada al modelo («x8d micas normal»)
    assert.ok(fallas.length <= 5, `fallas: ${fallas.map(f => f[0]).join(', ')}`);
});

test('marcaDe: nunca devuelve «Otra» y siempre una marca de MARCAS', () => {
    for (const n of ['a15', '15', 'redmi 13c', 'g24', 'reno 11', 'honor 90', 'y9s', 'guante', '', null])
        assert.ok(marcaDe(n) === null || (MARCAS.includes(marcaDe(n)) && marcaDe(n) !== 'Otra'), String(n));
});

test('marcaEfectiva: guardada, deducida o vacía; solo en Fundas', () => {
    assert.equal(marcaEfectiva({ category: 'Fundas', name: 'a58', marca: 'OPPO' }), 'OPPO');
    assert.equal(marcaEfectiva({ category: 'Fundas', name: 'a58' }), 'Samsung');
    assert.equal(marcaEfectiva({ category: 'Fundas', name: 'guante' }), '');
    assert.equal(marcaEfectiva({ category: 'Micas', name: 'a58', marca: 'OPPO' }), '');
});

test('renglonesIdenticos: una «a58» Samsung y una OPPO no son el mismo renglón', () => {
    const viejo = { name: 'a58', category: 'Fundas', type: '', quantity: 1, price: 0, colors: ['Negro'], fundaTypes: [] };
    assert.equal(renglonesIdenticos(viejo, { ...viejo, marca: 'Samsung' }), true);   // viejo sin marca = deducida
    assert.equal(renglonesIdenticos(viejo, { ...viejo, marca: 'OPPO' }), false);
});
