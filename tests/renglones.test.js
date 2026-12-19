// Prueba de renglonesIdenticos (modelos.js). Correr con: node --test tests/*.test.js
const test   = require('node:test');
const assert = require('node:assert/strict');
const { renglonesIdenticos } = require('../modelos.js');

// El caso real: «60 fusion» en Fundas con Azul, Lila, Transparente y Uso rudo
const funda = {
    name: '60 fusion', category: 'Fundas', type: '', quantity: 4, price: 0,
    colors: ['Azul', 'Lila'], fundaTypes: ['Transparente', 'Uso rudo'],
};

test('idéntico: mismo renglón', () => {
    assert.equal(renglonesIdenticos(funda, { ...funda }), true);
});

test('idéntico: mayúsculas, acentos y espacios de más en el nombre', () => {
    assert.equal(renglonesIdenticos(funda, { ...funda, name: '  60  FUSIÓN ' }), true);
});

test('idéntico: variantes en otro orden', () => {
    const otroOrden = { ...funda, colors: ['Lila', 'Azul'], fundaTypes: ['Uso rudo', 'Transparente'] };
    assert.equal(renglonesIdenticos(funda, otroOrden), true);
});

test('distinto: un color de más', () => {
    const conRojo = { ...funda, colors: ['Azul', 'Lila', 'Rojo'], quantity: 5 };
    assert.equal(renglonesIdenticos(funda, conRojo), false);
});

test('distinto: cambia un color aunque la cantidad sea la misma', () => {
    assert.equal(renglonesIdenticos(funda, { ...funda, colors: ['Azul', 'Rojo'] }), false);
});

test('distinto: el nombre escrito de otra forma', () => {
    const viejo = { name: 'ip 15', category: 'Micas', type: '9D', quantity: 2, price: 100 };
    assert.equal(renglonesIdenticos(viejo, { ...viejo, name: 'iPhone 15' }), false);
});

test('distinto: otra cantidad', () => {
    const viejo = { name: 'a15', category: 'Micas', type: '9D', quantity: 2, price: 100 };
    assert.equal(renglonesIdenticos(viejo, { ...viejo, quantity: 3 }), false);
});

test('distinto: otras piezas aunque den las mismas cajas (micas de local)', () => {
    const viejo = { name: 'a15', category: 'Micas', type: '9D', quantity: 1, piezas: 6, price: 100 };
    assert.equal(renglonesIdenticos(viejo, { ...viejo, piezas: 8 }, { conPrecio: false }), false);
});

test('precio: cuenta con precios y se ignora en la lista de un local', () => {
    const viejo = { name: 'a15', category: 'Micas', type: '9D', quantity: 2, price: 100 };
    const otroPrecio = { ...viejo, price: 120 };
    assert.equal(renglonesIdenticos(viejo, otroPrecio), false);
    assert.equal(renglonesIdenticos(viejo, otroPrecio, { conPrecio: false }), true);
});

test('renglones viejos sin colors ni fundaTypes', () => {
    const viejo = { name: 'a15', category: 'Otros', quantity: 1, price: 50 };
    assert.equal(renglonesIdenticos(viejo, { ...viejo, colors: [], fundaTypes: [], type: '' }), true);
});
