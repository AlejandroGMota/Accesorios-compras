// Herramienta cotizaciones_hidrogel: las cotizaciones una por una, para ver por
// qué no cuadra una hoja. SOLO LECTURA: no escribe nada en Firestore.
//
// El cuadre (cuánto había, cuánto se vendió y cuánto queda) sale de
// sugerirPedido() de analytics/hidrogel-core.js, el mismo que usan pedido_kasr y
// la pestaña Hidrogel de Analytics: aquí no se vuelve a calcular.

import {
    HOJAS, SIN_KASR, DIAS_SIN_PEDIDO,
    parsearFecha, formatoFecha, formatoNumero, periodos, sugerirPedido,
} from '../../analytics/hidrogel-core.js';

const VENTAS  = 'hidrogel_ventas';
const PEDIDOS = 'hidrogel_pedidos';
const CONTEOS = 'hidrogel_conteos';
const COMPRAS = 'hidrogel_compras';

// Más que esto no cabe en una respuesta del chat; se dice cuántas faltaron
export const MAX_COTIZACIONES = 150;

const ZONA_MX = 'America/Mexico_City';
const horaMx = fecha => fecha.toLocaleTimeString('es-MX', { timeZone: ZONA_MX, hour: '2-digit', minute: '2-digit', hour12: false });

const texto = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// «NT68», «nt68», «HD», «privacidad matte» → la hoja de KASR o el producto sin KASR
export function buscarProducto({ hoja, tipo }) {
    const todos = [
        ...HOJAS.map(h => ({ clave: h.sku, nombre: `${h.sku} (${h.descripcion})`, tipos: h.tipos, kasr: true })),
        ...SIN_KASR.map(x => ({ clave: x.id, nombre: x.descripcion, tipos: x.tipos, kasr: false })),
    ];
    if (hoja) {
        const p = todos.find(x => texto(x.clave) === texto(hoja));
        if (!p) throw new Error(`No conozco la hoja «${hoja}». Usa una de: ${HOJAS.map(h => h.sku).join(', ')}.`);
        return p;
    }
    if (tipo) {
        const p = todos.find(x => x.tipos.some(t => texto(t) === texto(tipo)));
        if (!p) throw new Error(`No conozco el tipo «${tipo}». Usa uno de: ${[...HOJAS, ...SIN_KASR].flatMap(x => x.tipos).join(', ')}.`);
        return p;
    }
    return null;
}

const piezasDeTipos = (v, tipos) => (v.lineas || []).filter(l => tipos.includes(l.tipo)).reduce((n, l) => n + l.cantidad, 0);
const totalDe = v => v.total ?? (v.lineas || []).reduce((n, l) => n + l.cantidad * (l.precio ?? 0), 0);

// Desde cuándo cuenta lo vendido en el cuadre de esa hoja: el último conteo o, sin
// conteo, la llegada del último pedido que la trajo (igual que existencia())
function inicioCuadre(e) {
    if (e.conteo) return { fecha: e.conteo.fecha, por: `el conteo del ${formatoFecha(e.conteo.fecha)}` };
    if (e.pedido) return { fecha: e.pedido.fecha, por: `la llegada del pedido del ${formatoFecha(e.pedido.fecha)}` };
    return null;
}

function textoCuadre(producto, x) {
    const e = x.existencia;
    if (e.queda === null) return `${producto.nombre}: sin conteo ni ${producto.kasr ? 'pedido que haya llegado' : 'compra'}, no hay de dónde partir para cuadrar.`;
    const origen = e.conteo
        ? `conteo del ${formatoFecha(e.conteo.fecha)}: ${e.base}${e.entro ? ` + ${e.entro} que llegaron después` : ''}`
        : `${producto.kasr ? 'pedido' : 'compra'} que llegó el ${formatoFecha(e.pedido.fecha)}: ${e.base}`;
    const habia = e.base + e.entro;
    const lineas = [
        `Cuadre de ${producto.nombre}:`,
        `- Había: ${formatoNumero(habia)} (${origen})`,
        `- Vendidas desde entonces: ${formatoNumero(e.vendido)}`,
        `- Diferencia: ${e.queda < 0 ? `${formatoNumero(e.queda)} → NO CUADRA, se vendieron ${formatoNumero(-e.queda)} de más` : `quedan ${formatoNumero(e.queda)}`}`,
    ];
    if (e.enCamino) lineas.push(`- En camino (no cuenta en la diferencia): ${formatoNumero(e.enCamino)}`);
    if (e.queda < 0) {
        lineas.push('Para que cuadre: revisa abajo las cotizaciones que no se concretaron (pruebas, repetidas o cliente que no compró) ' +
            'y anúlalas tú, o registra un conteo físico de la hoja. Esta herramienta no cambia nada.');
    }
    return lineas.join('\n');
}

// La parte pura: datos ya leídos → texto para el chat
export function armarCotizaciones({ ventas, pedidos, conteos = [], compras = [], hoja, tipo, desde, hasta, ahora = new Date() }) {
    const producto = buscarProducto({ hoja, tipo });
    const s = sugerirPedido({ ventas, pedidos, conteos, compras, ahora });
    const cuadre = producto && [...s.hojas.map(h => ({ ...h, clave: h.sku })), ...s.sinKasr.map(x => ({ ...x, clave: x.id }))]
        .find(x => x.clave === producto.clave);

    // Ventana: la que pidan; si no, desde donde empieza el cuadre de esa hoja; si no,
    // desde el último pedido a KASR (como ventas_hidrogel)
    let inicio = desde ? parsearFecha(desde, '00:00') : null;
    let origen = '';
    if (!inicio && cuadre) {
        const ic = inicioCuadre(cuadre.existencia);
        if (ic) { inicio = ic.fecha; origen = ` (desde ${ic.por}, que es de donde parte el cuadre)`; }
    }
    if (!inicio) {
        const p = periodos(pedidos, ahora, conteos, compras);
        inicio = p.desdeGeneral;
        origen = p.ultimoPedido ? ' (desde el último pedido a KASR)' : ` (últimos ${DIAS_SIN_PEDIDO} días; no hay pedido registrado)`;
    }
    // Hasta el último segundo de ese día (parsearFecha da 23:59:00)
    const fin = hasta ? new Date(parsearFecha(hasta, '23:59').getTime() + 59_999) : ahora;

    // Las que tocan esa hoja (o todas), anuladas incluidas: también sirven para revisar
    const enVentana = ventas
        .filter(v => v.fecha >= inicio && v.fecha <= fin)
        .filter(v => !producto || piezasDeTipos(v, producto.tipos) > 0)
        .sort((a, b) => a.fecha - b.fecha);

    // En el celular se lee primero lo importante: el cuadre, y después la lista
    const lineas = [];
    if (cuadre) {
        lineas.push(textoCuadre(producto, cuadre));
        if (desde || hasta) lineas.push('(El cuadre siempre cuenta desde el último conteo o llegada, no desde las fechas que pediste.)');
        lineas.push('');
    } else if (s.noCuadran.length) {
        lineas.push(`⚠ No cuadra: ${s.noCuadran.map(x => x.sku || x.descripcion).join(', ')}. Pide esta herramienta con esa hoja para ver sus cotizaciones y el cuadre.`, '');
    }
    lineas.push(`Cotizaciones${producto ? ` con ${producto.nombre}` : ''} del ${formatoFecha(inicio)} al ${formatoFecha(fin)}${origen}:`);
    if (!enVentana.length) lineas.push('(ninguna)');
    for (const v of enVentana.slice(0, MAX_COTIZACIONES)) {
        const detalle = (v.lineas || []).map(l => `${l.cantidad} ${l.tipo}`).join(', ');
        const deLaHoja = producto ? ` · ${piezasDeTipos(v, producto.tipos)} de la hoja` : '';
        lineas.push(`- ${formatoFecha(v.fecha)} ${horaMx(v.fecha)} · ${v.cliente || 'sin cliente'} · ${detalle}${deLaHoja} · ` +
            `$${formatoNumero(totalDe(v))}${v.anulada ? ' · ANULADA (no cuenta)' : ''} [id ${v.id}]`);
    }
    if (enVentana.length > MAX_COTIZACIONES)
        lineas.push(`… y ${enVentana.length - MAX_COTIZACIONES} más. Acorta las fechas con desde y hasta.`);

    const validas  = enVentana.filter(v => !v.anulada);
    const anuladas = enVentana.length - validas.length;
    const piezas  = producto
        ? validas.reduce((n, v) => n + piezasDeTipos(v, producto.tipos), 0)
        : validas.reduce((n, v) => n + (v.lineas || []).reduce((m, l) => m + l.cantidad, 0), 0);
    lineas.push(`Total: ${validas.length} cotizaci${validas.length === 1 ? 'ón' : 'ones'} vigentes, ${formatoNumero(piezas)} pzs` +
        `${producto ? ' de esa hoja' : ''}${anuladas ? ` (más ${anuladas} anulada${anuladas === 1 ? '' : 's'})` : ''}.`);

    return lineas.join('\n');
}

// Si no se pueden leer (reglas o permisos), se sigue sin ellos, como pedido_kasr
function opcional(db, coleccion, limite) {
    return db.consultar(coleccion, { orden: 'DESCENDING', limite }).catch(err => {
        console.log(`No se pudieron leer ${coleccion}: ${err.message}`);
        return null;
    });
}

export const HERRAMIENTA_COTIZACIONES = {
    name: 'cotizaciones_hidrogel',
    description:
        'Lista las cotizaciones de hidrogel una por una (id, fecha, cliente, tipos y piezas, total y si está anulada) y, con una ' +
        'hoja o un tipo, el cuadre de esa hoja: cuánto había, cuánto se vendió y la diferencia. Úsala para revisar por qué no ' +
        'cuadra una hoja («No cuadra NT68») o para ver qué cotizaciones hubo en un periodo. Solo lee: no anula ni cambia nada.',
    inputSchema: {
        type: 'object',
        properties: {
            hoja:  { type: 'string', description: 'SKU de la hoja de KASR, p. ej. NT68 (HD) o NT69 (Matte)' },
            tipo:  { type: 'string', description: 'Tipo de mica, p. ej. HD o Privacidad Matte, si no saben la hoja' },
            desde: { type: 'string', description: 'AAAA-MM-DD (hora de México), inclusive. Sin ella: desde donde parte el cuadre de esa hoja o, sin hoja, desde el último pedido a KASR' },
            hasta: { type: 'string', description: 'AAAA-MM-DD (hora de México), inclusive' },
        },
        additionalProperties: false,
    },
    async ejecutar({ hoja, tipo, desde, hasta }, db) {
        buscarProducto({ hoja, tipo });   // el error de hoja o tipo desconocido sale antes de leer nada
        const [pedidos, leidosConteos, leidasCompras] = await Promise.all([
            db.consultar(PEDIDOS, { orden: 'DESCENDING', limite: 50 }), opcional(db, CONTEOS, 200), opcional(db, COMPRAS, 50),
        ]);
        const conteos = leidosConteos || [];
        const compras = leidasCompras || [];
        const ahora   = new Date();
        let inicio = periodos(pedidos, ahora, conteos, compras).inicio;
        if (desde) {
            const pedido = parsearFecha(desde, '00:00');
            if (pedido < inicio) inicio = pedido;
        }
        const ventas = await db.consultar(VENTAS, { desde: inicio });
        const respuesta = armarCotizaciones({ ventas, pedidos, conteos, compras, hoja, tipo, desde, hasta, ahora });
        return !leidosConteos || !leidasCompras
            ? `${respuesta}\n(No pude leer los conteos o las compras: el cuadre puede no estar al día.)`
            : respuesta;
    },
};
