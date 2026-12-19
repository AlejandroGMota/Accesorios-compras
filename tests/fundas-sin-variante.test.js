// Fundas con piezas que no tienen variante: la cantidad escrita a mano (o un
// renglón de antes de las pastillas) no se pierde al Sumar ni al comprar parte.
// Correr con: node --test tests/*.test.js
const test   = require('node:test');
const assert = require('node:assert/strict');
const { piezasFundas, sumarFundas, quedanFundas } = require('../modelos.js');

// Antes del arreglo, la lista calculaba la cantidad solo con colores + tipos
const cantidadVieja = p => (p.colors?.length ?? 0) + (p.fundaTypes?.length ?? 0);

test('piezas: la cantidad anotada cuenta aunque haya menos variantes', () => {
    assert.equal(piezasFundas({ quantity: 5, colors: ['Negro', 'Rojo'], fundaTypes: [] }), 5);
    assert.equal(piezasFundas({ quantity: 4, colors: [], fundaTypes: [] }), 4);
    assert.equal(piezasFundas({ quantity: 4 }), 4);
    // Lo normal: cantidad = variantes
    assert.equal(piezasFundas({ quantity: 3, colors: ['Negro', 'Negro'], fundaTypes: ['Magsafe'] }), 3);
    // Una cantidad menor que las variantes no se cree: cada variante es una pieza
    assert.equal(piezasFundas({ quantity: 1, colors: ['Negro', 'Rojo'] }), 2);
    assert.equal(piezasFundas({ quantity: 'x', colors: ['Negro'] }), 1);
});

test('Sumar: a15 ×4 sin pastillas + a15 ×2 sin pastillas = 6, no 0', () => {
    const viejo = { name: 'a15', category: 'Fundas', quantity: 4, colors: [], fundaTypes: [] };
    const nuevo = { name: 'a15', category: 'Fundas', quantity: 2, colors: [], fundaTypes: [] };
    assert.equal(cantidadVieja(sumarFundas(viejo, nuevo)), 0);   // lo que quedaba antes
    assert.deepEqual(sumarFundas(viejo, nuevo), { colors: [], fundaTypes: [], quantity: 6 });
});

test('Sumar: 5 piezas con Negro + Rojo, más una negra, son 6', () => {
    const viejo = { quantity: 5, colors: ['Negro', 'Rojo'], fundaTypes: [] };
    const nuevo = { quantity: 1, colors: ['Negro'], fundaTypes: [] };
    const suma  = sumarFundas(viejo, nuevo);
    assert.deepEqual(suma.colors, ['Negro', 'Negro', 'Rojo']);
    assert.equal(suma.quantity, 6);
});

test('Sumar: lo normal no cambia (Negro ×2 + Negro ×1 = 3)', () => {
    const suma = sumarFundas(
        { quantity: 2, colors: ['Negro', 'Negro'], fundaTypes: [] },
        { quantity: 1, colors: ['Negro'], fundaTypes: [] });
    assert.deepEqual(suma, { colors: ['Negro', 'Negro', 'Negro'], fundaTypes: [], quantity: 3 });
});

test('Compra parcial: de 5 piezas con Negro + Rojo, comprar la negra deja 4, no 1', () => {
    const renglon = { quantity: 5, colors: ['Negro', 'Rojo'], fundaTypes: [] };
    const quedan  = quedanFundas(renglon, { colores: ['Negro'], tipos: [] });
    assert.deepEqual(quedan.colors, ['Rojo']);
    assert.equal(quedan.quantity, 4);
});

test('Compra parcial: lo normal no cambia (de Negro ×3 + Magsafe, comprar 1 negra deja 3)', () => {
    const renglon = { quantity: 4, colors: ['Negro', 'Negro', 'Negro'], fundaTypes: ['Magsafe'] };
    const quedan  = quedanFundas(renglon, { colores: ['Negro'], tipos: [] });
    assert.deepEqual(quedan, { colors: ['Negro', 'Negro'], fundaTypes: ['Magsafe'], quantity: 3 });
});
