#!/usr/bin/env node
// Restaura un respaldo de respaldar.js en un PROYECTO DE PRUEBA o en el emulador.
//
//   node respaldo/restaurar.js respaldo-firestore-2026-12-19.tar.gz --emulador localhost:8080 --proyecto demo-accesorios
//   FIREBASE_SERVICE_ACCOUNT='{…}' node respaldo/restaurar.js <archivo> --proyecto mi-proyecto-de-prueba
//
// Opciones:
//   --proyecto <id>        obligatorio: a dónde se escribe
//   --emulador <host:puerto>  escribe en el emulador de Firestore (sin cuenta)
//   --colecciones a,b      solo esas colecciones
//   --confirmo <id>        confirma sin preguntar (para scripts); tiene que ser el mismo id
//   --sobre-produccion     única forma de escribir en el proyecto de donde salió
//                          el respaldo; además pide escribir «RESTAURAR <id>»
//
// Escribe cada documento completo con su mismo id: el que ya existe se
// reemplaza y el que no está en el respaldo se queda como está (no borra nada).

'use strict';

const fs       = require('node:fs');
const os       = require('node:os');
const path     = require('node:path');
const readline = require('node:readline/promises');
const { execFileSync } = require('node:child_process');
const { leerCuenta, cliente } = require('./firestore.js');
const { FORMATO } = require('./respaldar.js');

function leerOpciones(argv) {
    const o = { archivo: null, colecciones: null };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const valor = () => {
            const v = argv[++i];
            if (!v || v.startsWith('--')) throw new Error(`A ${a} le falta su valor.`);
            return v;
        };
        if      (a === '--proyecto')          o.proyecto = valor();
        else if (a === '--emulador')          o.emulador = valor();
        else if (a === '--colecciones')       o.colecciones = valor().split(',').map(s => s.trim()).filter(Boolean);
        else if (a === '--confirmo')          o.confirmo = valor();
        else if (a === '--sobre-produccion')  o.sobreProduccion = true;
        else if (a.startsWith('--'))          throw new Error(`Opción desconocida: ${a}`);
        else if (!o.archivo)                  o.archivo = a;
        else throw new Error(`Sobra el argumento «${a}».`);
    }
    if (!o.archivo)  throw new Error('Falta el archivo .tar.gz del respaldo.');
    if (!o.proyecto) throw new Error('Falta --proyecto: hay que decir a qué proyecto se restaura (nunca se asume producción).');
    return o;
}

// Desempaca en una carpeta temporal y lee manifiesto y colecciones
function leerRespaldo(archivo) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'restaurar-'));
    try {
        execFileSync('tar', ['-xzf', archivo, '-C', tmp]);
        const [carpeta] = fs.readdirSync(tmp);
        const base = path.join(tmp, carpeta || '');
        const manifiesto = JSON.parse(fs.readFileSync(path.join(base, 'manifiesto.json'), 'utf8'));
        if (manifiesto.formato !== FORMATO) throw new Error(`Formato de respaldo ${manifiesto.formato}; este script lee el ${FORMATO}.`);
        const colecciones = {};
        for (const [nombre, info] of Object.entries(manifiesto.colecciones)) {
            const datos = JSON.parse(fs.readFileSync(path.join(base, 'colecciones', info.archivo), 'utf8'));
            if (datos.documentos.length !== info.documentos) {
                throw new Error(`${nombre}: el manifiesto dice ${info.documentos} documentos y el archivo trae ${datos.documentos.length}.`);
            }
            colecciones[nombre] = datos.documentos;
        }
        return { manifiesto, colecciones };
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}

// Lo que se pide escribir para seguir
function fraseDeConfirmacion(o, manifiesto) {
    return !o.emulador && o.proyecto === manifiesto.proyecto ? `RESTAURAR ${o.proyecto}` : o.proyecto;
}

// Revisa todo lo que impide restaurar antes de tocar nada
function validar(o, manifiesto, colecciones) {
    if (!o.emulador && o.proyecto === manifiesto.proyecto && !o.sobreProduccion) {
        throw new Error(`«${o.proyecto}» es el proyecto de donde salió el respaldo (producción). `
            + 'Restaura en un proyecto de prueba o en el emulador; si de verdad quieres escribir ahí, agrega --sobre-produccion.');
    }
    const elegidas = o.colecciones || Object.keys(colecciones);
    const faltan = elegidas.filter(c => !colecciones[c]);
    if (faltan.length) throw new Error(`El respaldo no trae: ${faltan.join(', ')}.`);
    return elegidas;
}

async function confirmar(o, frase, { entrada = process.stdin, salida = process.stdout } = {}) {
    if (o.confirmo !== undefined) {
        if (o.confirmo !== o.proyecto) throw new Error('--confirmo no coincide con --proyecto.');
        if (frase !== o.proyecto) throw new Error(`Sobre producción no vale --confirmo: hay que escribir «${frase}» a mano.`);
        return;
    }
    const rl = readline.createInterface({ input: entrada, output: salida });
    try {
        const r = await rl.question(`Escribe «${frase}» para continuar: `);
        if (r.trim() !== frase) throw new Error('No coincide: no se escribió nada.');
    } finally {
        rl.close();
    }
}

async function restaurar(db, colecciones, elegidas, log = () => {}) {
    let total = 0;
    for (const nombre of elegidas) {
        const docs = colecciones[nombre];
        await db.escribir(docs);
        total += docs.length;
        log(`${nombre}: ${docs.length}`);
    }
    return total;
}

async function main(argv = process.argv.slice(2), env = process.env, io = {}) {
    const o = leerOpciones(argv);
    const { manifiesto, colecciones } = leerRespaldo(o.archivo);
    const elegidas = validar(o, manifiesto, colecciones);
    const docs = elegidas.reduce((s, c) => s + colecciones[c].length, 0);

    console.log(`Respaldo de «${manifiesto.proyecto}» del ${manifiesto.exportado}`);
    console.log(`Destino: ${o.emulador ? `emulador ${o.emulador}, ` : ''}proyecto «${o.proyecto}»`);
    console.log(`Se escriben ${docs} documentos de ${elegidas.length} colecciones: ${elegidas.join(', ')}`);
    await confirmar(o, fraseDeConfirmacion(o, manifiesto), io);

    const cuenta = o.emulador ? null : leerCuenta(env.FIREBASE_SERVICE_ACCOUNT);
    const db = cliente({ proyecto: o.proyecto, cuenta, emulador: o.emulador, ...(io.fetch && { fetch: io.fetch }) });
    const total = await restaurar(db, colecciones, elegidas, l => console.log(`[restaurar] ${l}`));
    console.log(`[restaurar] listo: ${total} documentos en «${o.proyecto}»`);
    return total;
}

if (require.main === module) {
    main().catch(e => { console.error(`[restaurar] ERROR: ${e.message}`); process.exit(1); });
}

module.exports = { leerOpciones, leerRespaldo, validar, fraseDeConfirmacion, confirmar, restaurar, main };
