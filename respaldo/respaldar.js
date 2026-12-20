#!/usr/bin/env node
// Respaldo de Firestore: lee todas las colecciones de nivel superior y deja un
// .tar.gz con fecha, un JSON por colección. Lo cifra y lo sube respaldar.sh.
//
//   FIREBASE_SERVICE_ACCOUNT='{…}' node respaldo/respaldar.js /var/backups/accesorios
//
// Variables:
//   FIREBASE_SERVICE_ACCOUNT  JSON de la cuenta de servicio (solo lectura basta)
//   FIREBASE_PROJECT_ID       opcional; si falta, el project_id de la cuenta
//   RESPALDO_TZ               zona para la fecha del nombre (America/Mexico_City)
//
// La última línea que imprime es la ruta del .tar.gz, para que el wrapper la
// tome. La llave nunca se imprime ni se escribe.

'use strict';

const fs   = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { leerCuenta, cliente, rutaRelativa } = require('./firestore.js');

const FORMATO = 1;   // sube si cambia la forma de los archivos; restaurar.js lo revisa

function fechaLocal(ahora, zona) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
}

// Una colección por archivo. El nombre va codificado por si una colección
// trae caracteres que no caben en un nombre de archivo.
const archivoDe = coleccion => `${encodeURIComponent(coleccion)}.json`;

// Lee todo y escribe la carpeta. Devuelve el manifiesto.
async function exportar(db, carpeta, { ahora = new Date(), log = () => {} } = {}) {
    const colecciones = await db.listarColecciones();
    if (!colecciones.length) throw new Error('Firestore no devolvió ninguna colección: no se escribe un respaldo vacío.');

    fs.mkdirSync(path.join(carpeta, 'colecciones'), { recursive: true });
    const manifiesto = { formato: FORMATO, proyecto: db.proyecto, exportado: ahora.toISOString(), colecciones: {} };
    for (const coleccion of colecciones) {
        const crudos = await db.listarDocumentos(coleccion);
        const documentos = crudos.map(d => ({
            ruta:       rutaRelativa(d.name),
            fields:     d.fields || {},
            createTime: d.createTime,
            updateTime: d.updateTime,
        }));
        const archivo = archivoDe(coleccion);
        fs.writeFileSync(path.join(carpeta, 'colecciones', archivo),
            JSON.stringify({ coleccion, documentos }, null, 1));
        manifiesto.colecciones[coleccion] = { archivo, documentos: documentos.length };
        log(`${coleccion}: ${documentos.length}`);
    }
    fs.writeFileSync(path.join(carpeta, 'manifiesto.json'), JSON.stringify(manifiesto, null, 2));
    return manifiesto;
}

// Empaca la carpeta en <nombre>.tar.gz junto a ella y la borra. Antes de
// borrar, lee el paquete de vuelta: un .tar.gz que no se puede abrir no es un
// respaldo.
function empacar(carpeta) {
    const dir    = path.dirname(carpeta);
    const nombre = path.basename(carpeta);
    const salida = `${carpeta}.tar.gz`;
    execFileSync('tar', ['-czf', salida, '-C', dir, nombre]);
    const lista = execFileSync('tar', ['-tzf', salida], { encoding: 'utf8' });
    if (!lista.includes(`${nombre}/manifiesto.json`)) throw new Error(`El paquete ${salida} no trae manifiesto.json`);
    fs.rmSync(carpeta, { recursive: true, force: true });
    return salida;
}

async function main(argv = process.argv.slice(2), env = process.env) {
    const destino = argv[0] || '.';
    const cuenta  = leerCuenta(env.FIREBASE_SERVICE_ACCOUNT);
    const proyecto = env.FIREBASE_PROJECT_ID || cuenta.project_id;
    const db      = cliente({ proyecto, cuenta });
    const ahora   = new Date();
    const carpeta = path.resolve(destino, `respaldo-firestore-${fechaLocal(ahora, env.RESPALDO_TZ || 'America/Mexico_City')}`);

    // Si quedó una carpeta de un intento que tronó, se rehace desde cero
    fs.rmSync(carpeta, { recursive: true, force: true });
    try {
        const m = await exportar(db, carpeta, { ahora, log: l => console.log(`[respaldo] ${l}`) });
        const total = Object.values(m.colecciones).reduce((s, c) => s + c.documentos, 0);
        console.log(`[respaldo] ${Object.keys(m.colecciones).length} colecciones, ${total} documentos`);
    } catch (e) {
        fs.rmSync(carpeta, { recursive: true, force: true });
        throw e;
    }
    console.log(empacar(carpeta));
}

if (require.main === module) {
    main().catch(e => { console.error(`[respaldo] ERROR: ${e.message}`); process.exit(1); });
}

module.exports = { exportar, empacar, fechaLocal, archivoDe, FORMATO, main };
