// Varias piezas por color o por tipo en Fundas (modelos.js).
// Correr con: node --test tests/*.test.js
const test   = require('node:test');
const assert = require('node:assert/strict');
const {
    contarPiezas, textoPiezas, sumarPiezas, quitarPiezas, renglonesIdenticos,
} = require('../modelos.js');

// 3 negras y 2 rojas del mismo modelo, más una transparente
const funda = {
    name: 'a54', category: 'Fundas', type: '', quantity: 6, price: 0, marca: 'Samsung',
    colors: ['Negro', 'Negro', 'Negro', 'Rojo', 'Rojo'], fundaTypes: ['Transparente'],
};

// La cantidad de un renglón de fundas es colores + tipos, con repetidos
const cantidad = p => (p.colors?.length ?? 0) + (p.fundaTypes?.length ?? 0);

test('conteo: piezas por variante, en el orden en que aparecen', () => {
    assert.deepEqual(contarPiezas(funda.colors), [['Negro', 3], ['Rojo', 2]]);
    assert.deepEqual(contarPiezas(['Rojo', 'Negro', 'Rojo']), [['Rojo', 2], ['Negro', 1]]);
    assert.deepEqual(contarPiezas(undefined), []);
    assert.equal(cantidad(funda), 6);
});

test('texto: «Negro ×3, Rojo ×2» y la que va sola sin ×1', () => {
    assert.equal(textoPiezas(funda.colors), 'Negro ×3, Rojo ×2');
    assert.equal(textoPiezas(['Azul', 'Lila']), 'Azul, Lila');
    assert.equal(textoPiezas([]), '');
    assert.equal(textoPiezas(undefined), '');
});

test('suma: Negro ×2 + Negro ×1 = Negro ×3, con las iguales juntas', () => {
    assert.deepEqual(sumarPiezas(['Negro', 'Negro'], ['Negro']), ['Negro', 'Negro', 'Negro']);
    assert.deepEqual(
        sumarPiezas(['Negro', 'Rojo'], ['Azul', 'Negro']),
        ['Negro', 'Negro', 'Rojo', 'Azul']);
    assert.deepEqual(sumarPiezas(undefined, ['Rojo']), ['Rojo']);
});

test('suma: ya no se junta con un Set (Negro + Negro ya no es 1 Negro)', () => {
    const suma = sumarPiezas(['Negro'], ['Negro']);
    assert.equal(suma.length, 2);
    assert.equal(textoPiezas(suma), 'Negro ×2');
});

test('comparación: mismo conteo por variante, en cualquier orden', () => {
    const otroOrden = { ...funda, colors: ['Rojo', 'Negro', 'Rojo', 'Negro', 'Negro'] };
    assert.equal(renglonesIdenticos(funda, otroOrden), true);
    const minusculas = { ...funda, colors: ['negro', 'NEGRO', 'Negro', 'rojo', 'Rojo'] };
    assert.equal(renglonesIdenticos(funda, minusculas), true);
});

test('comparación: otro conteo no es idéntico, aunque las variantes sean las mismas', () => {
    const dosNegras = { ...funda, colors: ['Negro', 'Negro', 'Rojo', 'Rojo', 'Rojo'] };
    assert.equal(renglonesIdenticos(funda, dosNegras), false);
    const unaMenos = { ...funda, colors: ['Negro', 'Negro', 'Rojo', 'Rojo'], quantity: 5 };
    assert.equal(renglonesIdenticos(funda, unaMenos), false);
});

test('comparación: la marca sigue contando', () => {
    assert.equal(renglonesIdenticos(funda, { ...funda, marca: 'Motorola' }), false);
});

test('aviso «Ya está agregado»: en Fundas, Sumar ahora sí cambia el renglón', () => {
    // preguntarRepetido (lista-core.js) solo avisa si el renglón es idéntico Y
    // Sumar no cambiaría nada. Sumar el mismo renglón duplica las piezas, así
    // que sale el diálogo de siempre (Reescribir / Sumar)
    const suma = {
        ...funda,
        colors:     sumarPiezas(funda.colors, funda.colors),
        fundaTypes: sumarPiezas(funda.fundaTypes, funda.fundaTypes),
    };
    suma.quantity = cantidad(suma);
    assert.equal(renglonesIdenticos(funda, { ...funda }), true);
    assert.equal(renglonesIdenticos(funda, suma), false);
    assert.equal(textoPiezas([...suma.colors, ...suma.fundaTypes]), 'Negro ×6, Rojo ×4, Transparente ×2');
});

test('compra parcial: se quita una entrada por pieza comprada', () => {
    // Compró 2 negras y la transparente: quedan 1 negra y 2 rojas
    const colors     = quitarPiezas(funda.colors, ['Negro', 'Negro']);
    const fundaTypes = quitarPiezas(funda.fundaTypes, ['Transparente']);
    assert.deepEqual(colors, ['Negro', 'Rojo', 'Rojo']);
    assert.deepEqual(fundaTypes, []);
    assert.equal(colors.length + fundaTypes.length, 3);
    assert.equal(textoPiezas(colors), 'Negro, Rojo ×2');
});

test('compra parcial: lo comprado más lo que queda da el renglón original', () => {
    const compradas = ['Rojo', 'Negro'];
    const quedan    = quitarPiezas(funda.colors, compradas);
    assert.deepEqual(contarPiezas(sumarPiezas(quedan, compradas)).sort(),
        contarPiezas(funda.colors).sort());
});

test('compra parcial: no quita más de las que hay ni lo que no está', () => {
    assert.deepEqual(quitarPiezas(['Negro'], ['Negro', 'Negro']), []);
    assert.deepEqual(quitarPiezas(['Negro', 'Rojo'], ['Azul']), ['Negro', 'Rojo']);
    assert.deepEqual(quitarPiezas(undefined, ['Azul']), []);
});

test('renglón viejo sin repetidos se lee igual que antes', () => {
    const viejo = {
        name: '60 fusion', category: 'Fundas', type: '', quantity: 3, price: 0,
        colors: ['Azul', 'Lila'], fundaTypes: ['Transparente'],
    };
    assert.equal(textoPiezas(viejo.colors), 'Azul, Lila');
    assert.equal(cantidad(viejo), viejo.quantity);
    assert.equal(renglonesIdenticos(viejo, { ...viejo, colors: ['Lila', 'Azul'] }), true);
    assert.deepEqual(quitarPiezas(viejo.colors, ['Lila']), ['Azul']);
});
