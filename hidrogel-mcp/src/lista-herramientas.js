// Herramientas lista_* del conector: la lista de accesorios desde el chat.
// Escriben los mismos documentos que la app (lista-core.js); la lógica pura y
// las validaciones de las reglas v6 están en lista.js. Nada se borra desde aquí.

import {
    CATEGORIAS, COLORES_FUNDA, TIPOS_FUNDA, MARCAS, LOCAL_CON_PRECIOS, BORRAR,
    parsearAliases, modeloCanonico, aplicarPrecios, armarProducto, buscarRepetido, sumarRenglones,
    cambiosReemplazo, planCompraParcial, datosRegistro, specRegistro, tipoDeRegistro, textoLista,
    detalleRenglon, textoPiezas, expandirPiezas, contarPiezas, validarItemNuevo, validarCambioItem,
    validarRegistro, nuevoId, claveLocal, marcaEfectiva, leerPrecio, PRECIO_MAXIMO,
} from './lista.js';

const ITEMS   = 'items';
const LOCALES = 'locales';

// El mismo aliases.csv que usan la app y Analytics, tal como está publicado
const ALIASES_URL = 'https://accesories.alejandrogmota.com/analytics/aliases.csv';
const ALIASES_VIGENCIA_MS = 60 * 60 * 1000;
let aliases = { map: null, hasta: 0 };

// Sin el archivo la app sigue con el nombre tal cual (cargarAliases); aquí igual
async function cargarAliases() {
    if (aliases.map && Date.now() < aliases.hasta) return aliases.map;
    try {
        const resp = await fetch(ALIASES_URL);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        aliases = { map: parsearAliases(await resp.text()), hasta: Date.now() + ALIASES_VIGENCIA_MS };
        return aliases.map;
    } catch (err) {
        console.log(`aliases.csv no disponible, se usa el nombre tal cual: ${err.message}`);
        return new Map();
    }
}

async function cargarPrecios(db) {
    try {
        return aplicarPrecios((await db.leer('config', 'precios')) ?? {});
    } catch (err) {
        console.log(`config/precios no disponible, se usan los de base: ${err.message}`);
        return aplicarPrecios({});
    }
}

async function cargarLocales(db) {
    return (await db.todos(LOCALES)).sort((a, b) => (a.nombre ?? '').localeCompare(b.nombre ?? '', 'es'));
}

// Por id o por nombre, sin acentos ni mayúsculas
async function resolverLocal(db, local) {
    const locales = await cargarLocales(db);
    const buscado = claveLocal(local);
    const encontrado = locales.find(l => l.id === local)
        ?? locales.find(l => claveLocal(l.nombre) === buscado)
        ?? (() => {
            const parecidos = locales.filter(l => claveLocal(l.nombre).includes(buscado));
            return parecidos.length === 1 ? parecidos[0] : null;
        })();
    if (!encontrado) {
        const nombres = locales.filter(l => l.activo !== false).map(l => `${l.nombre} (${l.id})`).join(', ');
        throw new Error(`No encontré el local «${local}». Los locales son: ${nombres}.`);
    }
    return encontrado;
}

const nombreDe = l => l.nombre ?? l.id;

// El registro de historial de un renglón (buscarRegistro): por analyticsId y,
// en renglones viejos, por nombre, tipo y cantidad. Devuelve { col, id, datos } o null.
async function buscarRegistro(db, product) {
    const spec = specRegistro(product.category);
    if (product.analyticsId) {
        const datos = await db.leer(spec.col, product.analyticsId);
        return datos ? { col: spec.col, id: product.analyticsId, datos, encontradoPorNombre: false } : null;
    }
    const candidatos = (await db.buscarIguales(spec.col, { [`${spec.campoNombre}_original`]: product.name }))
        .filter(d => d.tipo === tipoDeRegistro(product) && d.cantidad === product.quantity && !d.anulado)
        .sort((a, b) => (b.fecha?.getTime?.() ?? 0) - (a.fecha?.getTime?.() ?? 0));
    const d = candidatos[0];
    return d ? { col: spec.col, id: d.id, datos: d, encontradoPorNombre: true } : null;
}

const crear      = (col, id, datos)  => ({ col, id, datos, crear: true });
const actualizar = (col, id, datos)  => ({ col, id, datos, crear: false });

function piezasEsquema(lista, que) {
    return {
        type: 'array',
        description: `${que} con sus piezas: «3 negras y 2 rojas» = [{ "nombre": "Negro", "piezas": 3 }, { "nombre": "Rojo", "piezas": 2 }].`,
        items: {
            type: 'object',
            properties: {
                nombre: { type: 'string', enum: lista },
                piezas: { type: 'integer', minimum: 1, default: 1 },
            },
            required: ['nombre'],
            additionalProperties: false,
        },
    };
}

export const HERRAMIENTAS_LISTA = [
    {
        name: 'lista_locales',
        description:
            'Los locales activos de la lista de accesorios (Tianguis, Santa Gertrudis, …), con su id. ' +
            'Úsala cuando no sepas de qué local hablan o antes de anotar en un local nuevo para ti.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        async ejecutar(_, db) {
            const locales = (await cargarLocales(db)).filter(l => l.activo !== false);
            if (!locales.length) return 'Todavía no hay locales.';
            return ['Locales activos:', ...locales.map(l => `- ${nombreDe(l)} (id ${l.id})${l.id === LOCAL_CON_PRECIOS ? ' · con precios' : ''}`)].join('\n');
        },
    },
    {
        name: 'lista_ver',
        description:
            'Lo que falta por comprar en la lista de accesorios (lo no palomeado), por categoría, con piezas; ' +
            'las Fundas agrupadas por marca como en la app y, en el Tianguis, con subtotales. Úsala para «¿qué falta?», ' +
            '«¿qué fundas hay que comprar?» o antes de palomear. Sin local, muestra todos los locales con pendientes. ' +
            'Cada renglón trae su [id] para lista_comprado.',
        inputSchema: {
            type: 'object',
            properties: {
                local:     { type: 'string', description: 'Id o nombre del local (p. ej. «tianguis» o «Santa Gertrudis»). Omítelo para ver todos.' },
                categoria: { type: 'string', enum: CATEGORIAS },
            },
            additionalProperties: false,
        },
        async ejecutar({ local, categoria }, db) {
            if (local) {
                const l = await resolverLocal(db, local);
                const items = await db.buscarIguales(ITEMS, { local: l.id });
                return textoLista(items, { local: l.id, nombreLocal: nombreDe(l), categoria });
            }
            const [locales, items] = await Promise.all([cargarLocales(db), db.todos(ITEMS)]);
            const conPendientes = locales.filter(l => l.activo !== false
                && items.some(p => p.local === l.id && !p.comprada && (!categoria || p.category === categoria)));
            if (!conPendientes.length) return `No hay nada pendiente${categoria ? ` en ${categoria}` : ''} en ningún local.`;
            return conPendientes.map(l => textoLista(items, { local: l.id, nombreLocal: nombreDe(l), categoria })).join('\n\n');
        },
    },
    {
        name: 'lista_agregar',
        description:
            'Anota un renglón en la lista de accesorios de un local, igual que «Agregar» en la app. Úsala cuando digan ' +
            '«anota…», «falta…», «hay que comprar…». Un modelo por llamada. En Fundas di los colores y/o tipos con sus piezas ' +
            '(la cantidad sale de ahí: 3 negras + 2 transparentes = 5); la marca se deduce del nombre si no la dicen. ' +
            'En Micas el tipo es obligatorio; en un local que no es el Tianguis, la 9D y la 9H se anotan en piezas y se ' +
            'guardan en cajas de 10, como en la app. Si el mismo modelo ya está pendiente en ese local (misma categoría, ' +
            'tipo y, en Fundas, marca), SUMA a ese renglón en vez de duplicarlo. Si dicen el precio («a $25 cada una»), ' +
            'pásalo en precio: es por unidad, en MXN (por funda; en micas 9D y 9H, por caja, como en la app). Sin precio, ' +
            'un renglón nuevo lleva el de proveedor (micas e hidrogel) o 0, y al sumar a uno que ya estaba se queda el ' +
            'precio que tenía. Un solo precio por renglón, aunque las fundas sean de varios colores o tipos. Los ' +
            'subtotales de lista_ver solo salen en el Tianguis.',
        inputSchema: {
            type: 'object',
            properties: {
                local:     { type: 'string', description: 'Id o nombre del local' },
                categoria: { type: 'string', enum: CATEGORIAS },
                nombre:    { type: 'string', description: 'El modelo como se anota en la app: «a54», «iPhone 15», «60 fusion», «oppo a58»' },
                tipo:      { type: 'string', description: 'Micas: 9D, 9H o Privacidad. Hidrogel: matte, privacidad, hd o blueray. Fundas nuevas: Dificil de vender, Muy nuevo o Urgente. 1hora: Audifonos BT, Cables 2M, Cables 50 o Cargador Completo. Las demás categorías no llevan.' },
                colores:   piezasEsquema(COLORES_FUNDA, 'Solo Fundas: colores'),
                tipos:     piezasEsquema(TIPOS_FUNDA, 'Solo Fundas: tipos de funda'),
                cantidad:  { type: 'integer', minimum: 1, description: 'Todas menos Fundas' },
                marca:     { type: 'string', enum: MARCAS, description: 'Solo Fundas, si la dicen o si la deducida del nombre no es (p. ej. una OPPO anotada «a58»)' },
                precio:    { type: 'number', minimum: 0, maximum: PRECIO_MAXIMO, description: 'Opcional. Precio unitario en MXN, si lo dicen. Omítelo si no lo dicen.' },
            },
            required: ['local', 'categoria', 'nombre'],
            additionalProperties: false,
        },
        async ejecutar(args, db) {
            const l = await resolverLocal(db, args.local);
            const [aliasMap, precios, items] = await Promise.all([
                cargarAliases(), cargarPrecios(db), db.buscarIguales(ITEMS, { local: l.id }),
            ]);
            const product   = armarProducto({ ...args, local: l.id }, { precios });
            const conPrecio = l.id === LOCAL_CON_PRECIOS;
            const ahora     = new Date();
            const aviso     = l.activo === false ? '\n(Ojo: este local está marcado como inactivo.)' : '';

            const repetido = buscarRepetido(items, product, l.id, aliasMap);
            if (repetido) {
                // reemplazarRenglon(repetido, sumarRenglones(repetido, product))
                const suma = sumarRenglones(repetido, product);
                // Sin precio dicho se queda el que ya tenía el renglón (puesto a mano en la app o antes en el chat)
                if (args.precio === undefined && typeof repetido.price === 'number') suma.price = repetido.price;
                const { item, registro } = cambiosReemplazo(repetido, suma);
                const reg = await buscarRegistro(db, repetido);
                // Como en la app: el registro encontrado por nombre queda ligado al renglón
                if (reg?.encontradoPorNombre) item.analyticsId = reg.id;
                validarCambioItem(item);
                const escrituras = [actualizar(ITEMS, repetido.id, item)];
                if (reg) {
                    validarRegistro(registro);
                    escrituras.push(actualizar(reg.col, reg.id, registro));
                }
                await db.confirmar(escrituras);
                const despues = { ...repetido, ...suma };
                return `Ya estaba «${repetido.name}» pendiente en ${nombreDe(l)}: le sumé y quedó en ` +
                    `${detalleRenglon(despues, conPrecio)}. [id ${repetido.id}]${aviso}`;
            }

            const itemId = nuevoId();
            const spec   = specRegistro(product.category);
            const regId  = nuevoId();
            const doc = {
                ...product,
                local:       l.id,
                comprada:    null,
                creado:      ahora.getTime(),
                analyticsId: regId,
            };
            const datos = datosRegistro({ ...product, local: l.id }, product.quantity, { aliasMap, ahora });
            validarItemNuevo(doc);
            validarRegistro(datos);
            await db.confirmar([crear(ITEMS, itemId, doc), crear(spec.col, regId, datos)]);
            const marca = product.category === 'Fundas' ? ` (${marcaEfectiva(product) || 'sin marca'})` : '';
            return `Anotado en ${nombreDe(l)}: ${product.category} · «${product.name}»${marca} · ` +
                `${detalleRenglon(product, conPrecio)}. [id ${itemId}]${aviso}`;
        },
    },
    {
        name: 'lista_precio',
        description:
            'Cambia el precio unitario (MXN) de un renglón pendiente de la lista de accesorios, por su id (de lista_ver o ' +
            'lista_agregar). Úsala cuando digan «la x5c va a $25», «cámbiale el precio a…». No cambia cantidades, piezas ni ' +
            'colores, y no toca renglones ya palomeados.',
        inputSchema: {
            type: 'object',
            properties: {
                id:     { type: 'string', description: 'El [id] del renglón' },
                precio: { type: 'number', minimum: 0, maximum: PRECIO_MAXIMO, description: 'Precio unitario en MXN' },
            },
            required: ['id', 'precio'],
            additionalProperties: false,
        },
        async ejecutar({ id, precio }, db) {
            const price = leerPrecio(precio);
            if (price === undefined) throw new Error('Falta el precio.');
            const datos = await db.leer(ITEMS, id);
            if (!datos) throw new Error(`No existe el renglón ${id}. Búscalo con lista_ver.`);
            const product = { id, ...datos };
            if (product.comprada) throw new Error(`«${product.name}» ya está palomeado; su precio ya no se cambia desde el chat.`);
            const antes = product.price ?? 0;
            if (antes === price) return `«${product.name}» ya tenía $${price}. [id ${id}]`;

            const cambioItem = { price };
            const escrituras = [];
            const reg = await buscarRegistro(db, product);
            if (reg) {
                // El registro pendiente lleva el mismo precio que el renglón (cambiosReemplazo)
                const cambio = { precio: price };
                validarRegistro(cambio);
                escrituras.push(actualizar(reg.col, reg.id, cambio));
                if (reg.encontradoPorNombre) cambioItem.analyticsId = reg.id;
            }
            validarCambioItem(cambioItem);
            escrituras.unshift(actualizar(ITEMS, id, cambioItem));
            await db.confirmar(escrituras);
            const conPrecio = product.local === LOCAL_CON_PRECIOS;
            const aviso = conPrecio ? '' : ' (En este local la lista no muestra precios ni subtotales.)';
            return `Precio de «${product.name}»: $${antes} → $${price} por unidad; ` +
                `${product.quantity} × $${price} = $${Math.round(product.quantity * price * 100) / 100}. [id ${id}]${aviso}`;
        },
    },
    {
        name: 'lista_comprado',
        description:
            'Palomea un renglón de la lista de accesorios (ya se compró), o registra que se compró solo una parte, ' +
            'igual que el ✓ y «compré menos» en la app. Úsala cuando digan «ya compré…», «ya traje…». Identifica el renglón ' +
            'con su id (de lista_ver) o con local + nombre (+ categoría si el modelo está en varias). Sin cantidad ni piezas, ' +
            'palomea todo. En Fundas, si compraron solo una parte, di qué colores y tipos con sus piezas; con una sola ' +
            'variante basta la cantidad. Lo que falte se queda pendiente en la lista. No borra nada.',
        inputSchema: {
            type: 'object',
            properties: {
                id:        { type: 'string', description: 'El [id] que da lista_ver o lista_agregar' },
                local:     { type: 'string', description: 'Id o nombre del local, si no hay id' },
                nombre:    { type: 'string', description: 'El modelo, si no hay id' },
                categoria: { type: 'string', enum: CATEGORIAS, description: 'Para desempatar si el modelo está en varias categorías' },
                cantidad:  { type: 'integer', minimum: 1, description: 'Solo si compraron menos de lo anotado' },
                colores:   piezasEsquema(COLORES_FUNDA, 'Solo Fundas, compra parcial: colores comprados'),
                tipos:     piezasEsquema(TIPOS_FUNDA, 'Solo Fundas, compra parcial: tipos comprados'),
            },
            additionalProperties: false,
        },
        async ejecutar({ id, local, nombre, categoria, cantidad, colores, tipos }, db) {
            const aliasMap = await cargarAliases();
            let product;
            if (id) {
                const datos = await db.leer(ITEMS, id);
                if (!datos) throw new Error(`No existe el renglón ${id}. Búscalo con lista_ver.`);
                product = { id, ...datos };
            } else {
                if (!local || !nombre) throw new Error('Di el id del renglón, o el local y el nombre del modelo.');
                const l = await resolverLocal(db, local);
                const items = (await db.buscarIguales(ITEMS, { local: l.id }))
                    .filter(p => !p.comprada && (!categoria || p.category === categoria));
                const coinciden = items.filter(p => {
                    const opciones = { conAlias: p.category === 'Micas' };
                    return modeloCanonico(p.name, aliasMap, opciones) === modeloCanonico(nombre, aliasMap, opciones);
                });
                if (!coinciden.length) throw new Error(`No hay «${nombre}» pendiente en ${nombreDe(l)}${categoria ? ` (${categoria})` : ''}. Revisa con lista_ver.`);
                if (coinciden.length > 1) {
                    throw new Error(`Hay ${coinciden.length} renglones de «${nombre}» pendientes en ${nombreDe(l)}; di cuál con su id:\n` +
                        coinciden.map(p => `- ${p.category} · ${p.name} · ${detalleRenglon(p, l.id === LOCAL_CON_PRECIOS)} [id ${p.id}]`).join('\n'));
                }
                product = coinciden[0];
            }
            if (product.comprada) return `«${product.name}» ya estaba palomeado. [id ${product.id}]`;

            const conPrecio = product.local === LOCAL_CON_PRECIOS;
            const ahora = new Date();

            // ¿Toda o una parte? En Fundas la parte se dice por piezas de cada variante
            let elegido = null;
            if (product.category === 'Fundas') {
                const piezas = { colores: expandirPiezas(colores), tipos: expandirPiezas(tipos) };
                const n = piezas.colores.length + piezas.tipos.length;
                if (n) {
                    elegido = piezas;
                } else if (cantidad && cantidad < product.quantity) {
                    const variantes = [
                        ...contarPiezas(product.colors).map(([v]) => ['colores', v]),
                        ...contarPiezas(product.fundaTypes).map(([v]) => ['tipos', v]),
                    ];
                    if (variantes.length !== 1) {
                        throw new Error(`«${product.name}» tiene ${textoPiezas([...(product.colors ?? []), ...(product.fundaTypes ?? [])])}: ` +
                            'di qué colores y tipos se compraron, con sus piezas.');
                    }
                    const [donde, v] = variantes[0];
                    elegido = { colores: [], tipos: [], [donde]: Array(cantidad).fill(v) };
                }
                if (elegido && elegido.colores.length + elegido.tipos.length >= product.quantity) {
                    // Puede que sean exactamente todas: entonces es el ✓ normal
                    const plan = planCompraParcial(product, elegido);
                    if (plan.restante === 0) elegido = null;
                }
            } else if (cantidad && cantidad < product.quantity) {
                elegido = cantidad;
            }

            const reg = await buscarRegistro(db, product);

            if (elegido === null) {
                // marcarComprada()
                const escrituras = [];
                const cambioItem = { comprada: ahora.getTime() };
                if (reg) {
                    const cambio = { comprado: ahora, estado: 'comprado', cantidad: product.quantity };
                    validarRegistro(cambio);
                    escrituras.push(actualizar(reg.col, reg.id, cambio));
                    if (reg.encontradoPorNombre) cambioItem.analyticsId = reg.id;
                } else {
                    // Renglón de antes de que su categoría registrara nada: el registro nace comprado
                    const spec  = specRegistro(product.category);
                    const regId = nuevoId();
                    const datos = { ...datosRegistro(product, product.quantity, { aliasMap, ahora }), comprado: ahora, estado: 'comprado' };
                    validarRegistro(datos);
                    escrituras.push(crear(spec.col, regId, datos));
                    cambioItem.analyticsId = regId;
                }
                validarCambioItem(cambioItem);
                escrituras.unshift(actualizar(ITEMS, product.id, cambioItem));
                await db.confirmar(escrituras);
                return `Palomeado: «${product.name}» · ${detalleRenglon(product, conPrecio)}. [id ${product.id}]`;
            }

            // comprarParcial()
            const plan = planCompraParcial(product, elegido);
            if (plan.restante <= 0) throw new Error('Eso es todo el renglón: llámala sin cantidad para palomearlo.');
            const spec  = specRegistro(product.category);
            const regId = nuevoId();
            const datos = { ...datosRegistro(product, plan.cantidad, { aliasMap, ahora, compradas: plan.compradas }), estado: 'comprado', comprado: ahora };
            const cambioItem = {
                quantity: plan.restante,
                // Las piezas anotadas ya no cuadran con las cajas que faltan
                piezas:   BORRAR,
                ...(plan.quedan ? { colors: plan.quedan.colors, fundaTypes: plan.quedan.fundaTypes } : {}),
                ...(reg?.encontradoPorNombre ? { analyticsId: reg.id } : {}),
            };
            validarRegistro(datos);
            validarCambioItem(cambioItem);
            const escrituras = [actualizar(ITEMS, product.id, cambioItem), crear(spec.col, regId, datos)];
            if (reg) {
                const cambioPendiente = {
                    cantidad: plan.restante,
                    ...(plan.quedan ? { colores: plan.quedan.colors, tipos: plan.quedan.fundaTypes } : {}),
                };
                validarRegistro(cambioPendiente);
                escrituras.push(actualizar(reg.col, reg.id, cambioPendiente));
            }
            await db.confirmar(escrituras);
            const falta = plan.quedan
                ? textoPiezas([...plan.quedan.colors, ...plan.quedan.fundaTypes])
                : `${plan.restante}`;
            return `Compra parcial de «${product.name}»: compraste ${plan.cantidad}, falta ${falta}. [id ${product.id}]`;
        },
    },
];

export const INSTRUCCIONES_LISTA =
    'Para la lista de accesorios de los locales (sobre todo Fundas): lista_ver para saber qué falta, ' +
    'lista_agregar para anotar (un modelo por llamada; si ya estaba pendiente, suma; si dicen el precio por pieza, ' +
    'pásalo en precio), lista_precio para cambiar el precio de un renglón y lista_comprado para palomear ' +
    'o registrar una compra parcial. Si no sabes de qué local hablan, pregunta o usa lista_locales. ' +
    'Desde el chat no se borra nada de la lista.';
