// Pruebas de firestore.rules (v6) contra el emulador de Firestore.
// Corren en CI con `npm test` dentro de tests/rules; no hacen falta en la Mac.
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, test } from 'node:test';
import {
    assertFails,
    assertSucceeds,
    initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

const { FieldValue, Timestamp } = firebase.firestore;

let env;
const anonimo = () => env.unauthenticatedContext().firestore();
const admin   = () => env.authenticatedContext('admin-uid').firestore();
const otro    = () => env.authenticatedContext('no-admin').firestore();

// Lo que guarda la lista de un local al anotar un renglón (lista-core.js)
const itemNuevo = () => ({
    name: 'A54', price: 0, quantity: 2, category: 'Micas', type: '9D',
    colors: [], fundaTypes: [], local: 'tianguis', comprada: null,
    creado: Date.now(), analyticsId: '',
});

// Lo que guarda datosRegistro() en micas_compras
const registroNuevo = () => ({
    nombre: 'A54', nombre_original: 'a54', tipo: '9D', precio: 10, cantidad: 2,
    local: 'tianguis', fecha: Timestamp.now(), mes: 12, año: 2026, estado: 'pendiente',
});

// Lo que guarda venta.js
const ventaNueva = () => ({
    modelo: 'A54', modelo_original: 'a54', tipo: 'Transparente', variante: 'Negra',
    cantidad: 1, local: 'tianguis', fecha: FieldValue.serverTimestamp(), mes: 12, año: 2026,
});

// Siembra datos sin pasar por las reglas (como la consola o el Admin SDK)
const sembrar = fn => env.withSecurityRulesDisabled(ctx => fn(ctx.firestore()));

before(async () => {
    env = await initializeTestEnvironment({
        projectId: 'demo-accesorios',
        firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') },
    });
});
beforeEach(async () => {
    await env.clearFirestore();
    await sembrar(db => db.doc('admins/admin-uid').set({}));
});
after(async () => { await env?.cleanup(); });

describe('items (lista de cada local, sin cuenta)', () => {
    test('un local anota un renglón', async () => {
        await assertSucceeds(anonimo().collection('items').add(itemNuevo()));
    });
    test('con piezas (hidrogel) y marca', async () => {
        await assertSucceeds(anonimo().collection('items').add({ ...itemNuevo(), piezas: 30, marca: 'Samsung' }));
    });
    test('no acepta campos inventados', async () => {
        await assertFails(anonimo().collection('items').add({ ...itemNuevo(), esAdmin: true }));
    });
    test('no acepta tipos raros ni textos enormes', async () => {
        await assertFails(anonimo().collection('items').add({ ...itemNuevo(), quantity: '2' }));
        await assertFails(anonimo().collection('items').add({ ...itemNuevo(), name: 'x'.repeat(500) }));
        await assertFails(anonimo().collection('items').add({ ...itemNuevo(), colors: 'roja' }));
    });
    test('varias piezas del mismo color o tipo (una entrada por pieza)', async () => {
        const colors = [...Array(40).fill('Negra'), ...Array(20).fill('Roja')];
        const fundaTypes = Array(30).fill('Transparente');
        await assertSucceeds(anonimo().collection('items').add({
            ...itemNuevo(), category: 'Fundas', colors, fundaTypes, quantity: colors.length + fundaTypes.length,
        }));
    });
    test('sin local no se crea', async () => {
        const { local, ...sinLocal } = itemNuevo();
        await assertFails(anonimo().collection('items').add(sinLocal));
    });
    test('palomear, despalomear, sumar y quitar piezas', async () => {
        await sembrar(db => db.doc('items/i1').set({ ...itemNuevo(), piezas: 30 }));
        const ref = anonimo().doc('items/i1');
        await assertSucceeds(ref.update({ comprada: Date.now() }));
        await assertSucceeds(ref.update({ comprada: null }));
        await assertSucceeds(ref.update({ quantity: 3, price: 12, colors: ['Roja'], fundaTypes: [] }));
        await assertSucceeds(ref.update({ quantity: 1, piezas: FieldValue.delete() }));
        await assertSucceeds(ref.update({ analyticsId: 'abc123' }));
    });
    test('no se puede mover un renglón de local ni renombrarlo', async () => {
        await sembrar(db => db.doc('items/i1').set(itemNuevo()));
        await assertFails(anonimo().doc('items/i1').update({ local: 'otro' }));
        await assertFails(anonimo().doc('items/i1').update({ name: 'Otro' }));
    });
    test('un renglón viejo con un campo raro se sigue pudiendo palomear', async () => {
        await sembrar(db => db.doc('items/viejo').set({ ...itemNuevo(), campoViejo: 'x', type: 'y'.repeat(100) }));
        await assertSucceeds(anonimo().doc('items/viejo').update({ comprada: Date.now() }));
    });
    test('se puede borrar un renglón', async () => {
        await sembrar(db => db.doc('items/i1').set(itemNuevo()));
        await assertSucceeds(anonimo().doc('items/i1').delete());
    });
    test('el admin puede cambiar lo que sea (precios desde admin.html, migración)', async () => {
        await sembrar(db => db.doc('items/i1').set(itemNuevo()));
        await assertSucceeds(admin().doc('items/i1').update({ local: 'otro', price: 15 }));
    });
});

describe('historial de compras (micas_compras, fundas_compras, compras)', () => {
    for (const col of ['micas_compras', 'fundas_compras', 'compras']) {
        test(`${col}: se anota, se palomea y se anula, pero no se borra`, async () => {
            const ref = anonimo().collection(col).doc('r1');
            await assertSucceeds(ref.set(registroNuevo()));
            await assertSucceeds(ref.update({ cantidad: 3, precio: 12, colores: ['Roja'] }));
            await assertSucceeds(ref.update({ comprado: Timestamp.now(), estado: 'comprado', cantidad: 3 }));
            await assertSucceeds(ref.update({ comprado: FieldValue.delete(), estado: 'pendiente' }));
            await assertSucceeds(ref.update({ anulado: true, estado: 'anulado' }));
            await assertFails(ref.delete());
        });
    }
    test('compra parcial: se crea ya comprada', async () => {
        await assertSucceeds(anonimo().collection('micas_compras').add({
            ...registroNuevo(), estado: 'comprado', comprado: Timestamp.now(),
        }));
    });
    test('fundas_compras con modelo, tipos y marca', async () => {
        const { nombre, nombre_original, ...base } = registroNuevo();
        await assertSucceeds(anonimo().collection('fundas_compras').add({
            ...base, modelo: 'A54', modelo_original: 'a54', tipos: ['Transparente'], marca: 'Samsung',
        }));
    });
    test('compras con categoría', async () => {
        await assertSucceeds(anonimo().collection('compras').add({ ...registroNuevo(), categoria: 'Otros' }));
    });
    test('no se reescribe la historia: fecha, local ni nombre', async () => {
        await sembrar(db => db.doc('micas_compras/r1').set(registroNuevo()));
        const ref = anonimo().doc('micas_compras/r1');
        await assertFails(ref.update({ fecha: Timestamp.fromMillis(0) }));
        await assertFails(ref.update({ local: 'otro' }));
        await assertFails(ref.update({ nombre: 'Otro' }));
    });
    test('estado solo pendiente, comprado o anulado', async () => {
        await assertFails(anonimo().collection('micas_compras').add({ ...registroNuevo(), estado: 'regalo' }));
        await sembrar(db => db.doc('micas_compras/r1').set(registroNuevo()));
        await assertFails(anonimo().doc('micas_compras/r1').update({ estado: 'regalo' }));
    });
    test('la fecha tiene que ser fecha', async () => {
        await assertFails(anonimo().collection('micas_compras').add({ ...registroNuevo(), fecha: Date.now() }));
    });
});

describe('fundas_ventas (venta.html, sin cuenta)', () => {
    test('se registra una venta y se anula o desanula', async () => {
        const ref = anonimo().collection('fundas_ventas').doc('v1');
        await assertSucceeds(ref.set(ventaNueva()));
        await assertSucceeds(ref.update({ anulada: true }));
        await assertSucceeds(ref.update({ anulada: false }));
    });
    test('no se cambia la cantidad ni se borra', async () => {
        await sembrar(db => db.doc('fundas_ventas/v1').set({ ...ventaNueva(), fecha: Timestamp.now() }));
        await assertFails(anonimo().doc('fundas_ventas/v1').update({ cantidad: 10 }));
        await assertFails(anonimo().doc('fundas_ventas/v1').update({ anulada: 'sí' }));
        await assertFails(anonimo().doc('fundas_ventas/v1').delete());
    });
    test('no acepta campos inventados', async () => {
        await assertFails(anonimo().collection('fundas_ventas').add({ ...ventaNueva(), total: 999 }));
    });
});

describe('solo admin (Analytics con login)', () => {
    test('hidrogel: nadie sin admin lee ni escribe', async () => {
        await sembrar(db => db.doc('hidrogel_ventas/h1').set({ total: 100 }));
        for (const db of [anonimo(), otro()]) {
            await assertFails(db.doc('hidrogel_ventas/h1').get());
            await assertFails(db.collection('hidrogel_pedidos').add({ x: 1 }));
            await assertFails(db.collection('hidrogel_conteos').get());
            await assertFails(db.collection('hidrogel_compras').get());
        }
    });
    test('hidrogel: el admin lee, registra pedidos y compras, anula ventas; nada se borra', async () => {
        await sembrar(db => db.doc('hidrogel_ventas/h1').set({ total: 100 }));
        const db = admin();
        await assertSucceeds(db.doc('hidrogel_ventas/h1').get());
        await assertSucceeds(db.doc('hidrogel_ventas/h1').update({ anulada: true, motivo_anulacion: 'prueba' }));
        await assertSucceeds(db.collection('hidrogel_pedidos').doc('p1').set({ llego: false }));
        await assertSucceeds(db.doc('hidrogel_pedidos/p1').update({ llego: true }));
        await assertSucceeds(db.collection('hidrogel_compras').add({ x: 1 }));
        await assertSucceeds(db.collection('hidrogel_conteos').add({ x: 1 }));
        await assertFails(db.doc('hidrogel_ventas/h1').delete());
        await assertFails(db.doc('hidrogel_pedidos/p1').delete());
        await assertFails(db.collection('hidrogel_ventas').add({ x: 1 }));
    });
    test('visitas_celinki: solo el admin lee; nadie escribe desde el navegador', async () => {
        await sembrar(db => db.doc('visitas_celinki/d1').set({ pagina: '/' }));
        await assertFails(anonimo().doc('visitas_celinki/d1').get());
        await assertSucceeds(admin().doc('visitas_celinki/d1').get());
        await assertFails(admin().collection('visitas_celinki').add({ pagina: '/' }));
    });
    test('app (respaldo viejo): solo admin', async () => {
        await sembrar(db => db.doc('app/productos').set({ productos: [] }));
        await assertFails(anonimo().doc('app/productos').get());
        await assertSucceeds(admin().doc('app/productos').get());
    });
});

describe('lo que no cambió', () => {
    test('locales y precios: todos leen, solo el admin escribe', async () => {
        await sembrar(db => db.doc('locales/tianguis').set({ nombre: 'Tianguis' }));
        await assertSucceeds(anonimo().doc('locales/tianguis').get());
        await assertSucceeds(anonimo().doc('config/precios').get());
        await assertFails(anonimo().doc('locales/nuevo').set({ nombre: 'X' }));
        await assertFails(otro().doc('config/precios').set({ micas: 1 }));
        await assertSucceeds(admin().doc('config/precios').set({ micas: 1 }));
    });
    test('admins: cada quien lee el suyo; nadie escribe', async () => {
        await assertSucceeds(admin().doc('admins/admin-uid').get());
        await assertFails(otro().doc('admins/admin-uid').get());
        await assertFails(otro().doc('admins/no-admin').set({}));
    });
});
