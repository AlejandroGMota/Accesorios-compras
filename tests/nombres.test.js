// Prueba de nombreLocalVisible (nombres.js). Correr con: node --test tests/*.test.js
const test   = require('node:test');
const assert = require('node:assert/strict');
const { nombreLocalVisible } = require('../nombres.js');

test('nombreLocalVisible: primera letra de cada palabra en mayúscula', () => {
    assert.equal(nombreLocalVisible('santa gertrudis'), 'Santa Gertrudis');
    assert.equal(nombreLocalVisible('tianguis'), 'Tianguis');
    assert.equal(nombreLocalVisible('Local centro'), 'Local Centro');
    assert.equal(nombreLocalVisible('ñandú'), 'Ñandú');
    assert.equal(nombreLocalVisible('éxito 2'), 'Éxito 2');
});

test('nombreLocalVisible: no baja lo que ya va en mayúscula', () => {
    assert.equal(nombreLocalVisible('local CDMX'), 'Local CDMX');
    assert.equal(nombreLocalVisible("mcDonald's"), "McDonald's");
});

test('nombreLocalVisible: uniones en minúscula, salvo al inicio', () => {
    assert.equal(nombreLocalVisible('plaza de la fuente'), 'Plaza de la Fuente');
    assert.equal(nombreLocalVisible('Plaza De La Fuente'), 'Plaza de la Fuente');
    assert.equal(nombreLocalVisible('el centro'), 'El Centro');
});

test('nombreLocalVisible: espacios y valores raros', () => {
    assert.equal(nombreLocalVisible('  santa   gertrudis '), 'Santa   Gertrudis');
    assert.equal(nombreLocalVisible(''), '');
    assert.equal(nombreLocalVisible(undefined), '');
    assert.equal(nombreLocalVisible(null), '');
});
