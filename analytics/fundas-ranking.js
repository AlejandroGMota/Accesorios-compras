// Cálculos puros de la pestaña Fundas de Analytics: el tipo de una compra, sus
// piezas por variante y el ranking por marca y por modelo. Sin Firestore ni DOM,
// para que se prueben con node (tests/fundas-ranking.test.js).

const SIN_MARCA    = 'Sin marca';
const SIN_VARIANTE = '(sin variante)';

const textoLimpio = t => (typeof t === 'string' ? t.trim() : '');

// Una pieza es de un solo tipo: la rotación se calcula por tipo y una compra con
// varios tipos distintos no se puede repartir entre ellos sin inventar cómo. Se
// tolera `tipos[]` (los checkboxes de la lista) mientras traiga uno solo; desde
// las piezas ×N de la lista un mismo tipo puede venir repetido (dos
// transparentes son ['Transparente', 'Transparente']) y eso sigue siendo un tipo.
function tipoDeFunda(d) {
    const directo = textoLimpio(d.tipo);
    if (directo) return { tipo: directo, mixto: false };
    const lista = Array.isArray(d.tipos) ? d.tipos : Array.isArray(d.tipo) ? d.tipo : [];
    const distintos = [...new Set(lista.map(textoLimpio).filter(Boolean))];
    if (distintos.length === 1) return { tipo: distintos[0], mixto: false };
    return { tipo: null, mixto: distintos.length > 1 };
}

// Piezas enteras: media funda no existe, y un `cantidad` raro (texto, 0, negativo)
// no debe entrar al emparejado como si fuera una pieza.
function piezasDe(d) {
    const n = Math.round(Number(d.cantidad));
    return Number.isFinite(n) && n > 0 ? n : 0;
}

// Las piezas de una compra de fundas por variante: [{ tipo, piezas }, …].
// `colores` y `tipos` llevan una entrada por pieza (3 negras y 2 rojas son
// ['Negro', 'Negro', 'Negro', 'Rojo', 'Rojo']), así que cada variante cuenta
// tantas veces como aparece. Las piezas que la cantidad tiene de más («a15 ×6»
// con 4 colores marcados) se cuentan como «(sin variante)» en vez de perderse.
// Devuelve [] si la cantidad no sirve.
function partesDeCompra(d, tipo = tipoDeFunda(d).tipo) {
    const cantidad = piezasDe(d);
    if (!cantidad) return [];
    const variantes = [
        ...(Array.isArray(d.colores) ? d.colores : []),
        ...(Array.isArray(d.tipos) ? d.tipos : (tipo ? [tipo] : [])),
    ].map(textoLimpio).filter(Boolean);

    const cuenta = new Map();
    for (const v of variantes) cuenta.set(v, (cuenta.get(v) || 0) + 1);
    const partes = [...cuenta].map(([t, piezas]) => ({ tipo: t, piezas }));
    if (cantidad > variantes.length) partes.push({ tipo: SIN_VARIANTE, piezas: cantidad - variantes.length });
    return partes;
}

// [[variante, piezas], …] de más a menos; a empate, alfabético, y «(sin
// variante)» al final de su empate, que no es un color que surtir
function ordenarConteo(mapa) {
    return [...mapa].sort((a, b) => b[1] - a[1]
        || (a[0] === SIN_VARIANTE) - (b[0] === SIN_VARIANTE)
        || a[0].localeCompare(b[0], 'es'));
}

// «Negro ×12, Transparente ×8, Azul ×3 y 2 más». Siempre con «×N», también
// el 1, porque aquí se comparan cantidades.
function textoTop(pares, max = 3) {
    if (!pares.length) return '';
    const vistos = pares.slice(0, max).map(([v, n]) => `${v} ×${n}`).join(', ');
    const resto  = pares.length - max;
    return resto > 0 ? `${vistos} y ${resto} más` : vistos;
}

// La marca que más se repite entre los registros del modelo; la que guardó la
// lista gana a la deducida porque viene primero en los lotes.
function marcaMasVista(cuenta) {
    const [primera] = ordenarConteo(cuenta);
    return primera ? primera[0] : SIN_MARCA;
}

// Ranking por marca y por modelo con lo comprado (lotes ya filtrados por
// periodo y local) y lo vendido (ventas sin anular del mismo filtro). Cada lote y
// venta trae { modelo, conAlias, marca, tipo, piezas, fecha }.
//
// Mientras no haya ventas en el periodo se ordena por piezas compradas, que es
// el único dato que hay; con ventas, por vendidas, que es lo que pide el
// cliente, y a empate por compradas.
function rankingFundas(lotes, ventas) {
    const modelos = new Map();
    const fila = d => {
        if (!modelos.has(d.modelo)) {
            modelos.set(d.modelo, {
                modelo: d.modelo, conAlias: false, compradas: 0, vendidas: 0, ultima: null,
                marcas: new Map(), porCompra: new Map(), porVenta: new Map(),
            });
        }
        const f = modelos.get(d.modelo);
        f.conAlias = f.conAlias || !!d.conAlias;
        if (d.marca) f.marcas.set(d.marca, (f.marcas.get(d.marca) || 0) + d.piezas);
        return f;
    };

    for (const l of lotes) {
        const f = fila(l);
        f.compradas += l.piezas;
        f.porCompra.set(l.tipo, (f.porCompra.get(l.tipo) || 0) + l.piezas);
    }
    for (const v of ventas) {
        const f = fila(v);
        f.vendidas += v.piezas;
        f.porVenta.set(v.tipo, (f.porVenta.get(v.tipo) || 0) + v.piezas);
        if (!f.ultima || v.fecha > f.ultima) f.ultima = v.fecha;
    }

    const totalCompradas = lotes.reduce((s, l) => s + l.piezas, 0);
    const totalVendidas  = ventas.reduce((s, v) => s + v.piezas, 0);
    const conVentas      = totalVendidas > 0;
    const clave          = conVentas ? 'vendidas' : 'compradas';
    const otra           = conVentas ? 'compradas' : 'vendidas';
    const orden = (a, b, nombre) => b[clave] - a[clave] || b[otra] - a[otra] || a[nombre].localeCompare(b[nombre], 'es');

    const filasModelo = [...modelos.values()].map(f => {
        const variantesCompradas = ordenarConteo(f.porCompra);
        const variantesVendidas  = ordenarConteo(f.porVenta);
        return {
            modelo:    f.modelo,
            conAlias:  f.conAlias,
            marca:     marcaMasVista(f.marcas),
            compradas: f.compradas,
            vendidas:  f.vendidas,
            ultima:    f.ultima,
            pct:       totalVendidas ? f.vendidas / totalVendidas * 100 : 0,
            variantesCompradas,
            variantesVendidas,
            // Lo que usaba la tabla de antes: piezas vendidas por variante
            porTipo:   Object.fromEntries(variantesVendidas),
        };
    }).sort((a, b) => orden(a, b, 'modelo'));

    const marcas = new Map();
    for (const f of filasModelo) {
        if (!marcas.has(f.marca)) marcas.set(f.marca, { marca: f.marca, compradas: 0, vendidas: 0, modelos: 0 });
        const m = marcas.get(f.marca);
        m.compradas += f.compradas;
        m.vendidas  += f.vendidas;
        m.modelos   += 1;
    }
    // «Sin marca» siempre al final: no es una marca que comprar
    const filasMarca = [...marcas.values()].sort((a, b) =>
        (a.marca === SIN_MARCA) - (b.marca === SIN_MARCA) || orden(a, b, 'marca'));

    return { conVentas, totalCompradas, totalVendidas, marcas: filasMarca, modelos: filasModelo };
}

// Para las pruebas con node (tests/); en el navegador no hace nada
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        SIN_MARCA, SIN_VARIANTE,
        tipoDeFunda, piezasDe, partesDeCompra, textoTop, rankingFundas,
    };
}
