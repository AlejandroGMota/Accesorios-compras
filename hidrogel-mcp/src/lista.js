// Lista de accesorios desde el chat: la parte pura (sin Firestore).
//
// Arma los MISMOS documentos que escribe la app (lista-core.js) en `items` y
// en su historial (micas_compras, fundas_compras o compras) y los valida como
// las reglas v6 (firestore.rules), porque el conector entra con cuenta de
// servicio y se salta las reglas.
//
// El reconocimiento de modelos y marcas es una copia de modelos.js: el
// contenedor del conector solo lleva hidrogel-mcp/src y analytics/hidrogel-core.js
// (ver Dockerfile), y modelos.js es un script clásico, no un módulo.
// tests/lista-mcp.test.js compara las dos copias con aliases.csv para que no se
// separen: si cambias una regla de modelos.js, cámbiala aquí también.

// ========== Copia de modelos.js ==========

export function claveNombre(nombre) {
    return String(nombre || '')
        .toLowerCase()
        .replace(/\s+(deja|dejo|dejó|encargo|encargó)(?=\s|$).*$/, '')
        .replace(/\d{7,}/g, '')
        .replace(/[\s.,;:]+$/, '')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^op /, 'oppo ')
        .replace(/^(samsung )?(galaxy )?(?=[as] ?\d)/, '')
        .replace(/^(iphone|ip|i) ?(?=\d)/, '')
        .replace(/^iphone ?(?=x|se\b)/, '')
        .replace(/^(\d{1,2}) ?(pm|pro ?max)$/, '$1 pro max')
        .replace(/^(\d{1,2}) ?(pro|plus|mini)$/, '$1 $2');
}

const PATRONES_MODELO = [
    [/^a ?(\d{2}s?)$/,                     m => `Samsung Galaxy A${m[1]}`],
    [/^s ?(\d{2})( ?(fe|plus|ultra))?$/,   m => `Samsung Galaxy S${m[1]}${m[3] ? ` ${m[3] === 'fe' ? 'FE' : m[3][0].toUpperCase() + m[3].slice(1)}` : ''}`],
    [/^oppo a ?(\d{2})$/,                  m => `OPPO A${m[1]}`],
];

function modeloPorPatron(clave) {
    for (const [re, nombre] of PATRONES_MODELO) {
        const m = clave.match(re);
        if (m) return nombre(m);
    }
    return null;
}

export function parsearAliases(texto) {
    const map = new Map();
    texto.trim().split('\n').slice(1).forEach(linea => {
        const [alias, nombre] = linea.split(',').map(s => s.trim());
        if (!alias || !nombre) return;
        map.set(claveNombre(alias), nombre);
        if (!map.has(claveNombre(nombre))) map.set(claveNombre(nombre), nombre);
    });
    return map;
}

export function modeloCanonico(nombre, aliasMap, { conAlias = true } = {}) {
    const clave = claveNombre(nombre);
    if (conAlias && aliasMap?.has(clave)) return aliasMap.get(clave);
    return modeloPorPatron(clave) ?? clave;
}

export const MARCAS = ['Samsung', 'iPhone', 'Xiaomi', 'Motorola', 'OPPO', 'Honor', 'Huawei', 'Otra'];

const REGLAS_MARCA = [
    ['Samsung',  /^(samsung|galaxy)\b|^[as] ?\d{1,2}s?\b|^m ?\d{2}\b|^z ?(flip|fold)/],
    ['iPhone',   /^(iphone|ip)\b|^(1\d|[4-9])( ?(pro max|pro|plus|mini|e))?$|^(1\d|[4-9]) ?(\+|\/)|^(x|xr|xs|xs ?max|se)(\/|$)/],
    ['Xiaomi',   /^(xiaomi|redmi|poco|mi)\b|^note ?\d|^\d{1,2} ?[ct]\b/],
    ['Motorola', /^(motorola|moto|edge|razr)\b|^[eg] ?\d{1,3}[a-z]*\b|\bfusion\b/],
    ['OPPO',     /^(oppo|reno)\b/],
    ['Honor',    /^(honor|magic)\b|^x ?\d{1,2}[a-z]?( ?(pro|lite))?$|^\d{2,3}( ?(pro|lite))?$/],
    ['Huawei',   /^(huawei|nova|mate)\b|^y ?\d{1,2}[a-z]?\b|^p ?\d{2}\b/],
];

export function marcaDe(nombre) {
    const clave = claveNombre(nombre).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!clave) return null;
    for (const [marca, re] of REGLAS_MARCA) if (re.test(clave)) return marca;
    return null;
}

export function marcaEfectiva(p) {
    if (p?.category !== 'Fundas') return '';
    return p.marca || marcaDe(p.name) || '';
}

// ========== Piezas por variante (Fundas) ==========
// Igual que el PR #9 de la app: `colors`/`fundaTypes` llevan una entrada por
// pieza y se pueden repetir (3 negras = ['Negro', 'Negro', 'Negro']).

export function contarPiezas(lista) {
    const cuenta = new Map();
    for (const v of lista ?? []) cuenta.set(v, (cuenta.get(v) ?? 0) + 1);
    return [...cuenta];
}

export function textoPiezas(lista) {
    return contarPiezas(lista).map(([v, n]) => n > 1 ? `${v} ×${n}` : v).join(', ');
}

export function sumarPiezas(a, b) {
    return contarPiezas([...(a ?? []), ...(b ?? [])]).flatMap(([v, n]) => Array(n).fill(v));
}

// Copia de piezasFundas (modelos.js): la cantidad anotada a mano cuenta
// aunque haya menos variantes; las piezas sin variante no se pierden
export function piezasFundas(p) {
    const variantes = (p?.colors?.length ?? 0) + (p?.fundaTypes?.length ?? 0);
    return Math.max(Math.round(Number(p?.quantity)) || 0, variantes);
}

export function quitarPiezas(lista, quitar) {
    const falta = new Map(contarPiezas(quitar));
    return (lista ?? []).filter(v => {
        const n = falta.get(v) ?? 0;
        if (!n) return true;
        falta.set(v, n - 1);
        return false;
    });
}

// [{ nombre: 'Negro', piezas: 3 }] → ['Negro', 'Negro', 'Negro']
export function expandirPiezas(pares = []) {
    return pares.flatMap(({ nombre, piezas = 1 }) => Array(piezas).fill(nombre));
}

// ========== Opciones de la app (index.html y local.html) ==========

export const CATEGORIAS = ['Micas', 'Hidrogel', 'Fundas', 'Fundas nuevas', '1hora', 'Refacciones', 'Otros'];
export const TIPOS_POR_CATEGORIA = {
    'Micas':         ['9D', '9H', 'Privacidad'],
    'Hidrogel':      ['matte', 'privacidad', 'hd', 'blueray'],
    'Fundas nuevas': ['Dificil de vender', 'Muy nuevo', 'Urgente'],
    '1hora':         ['Audifonos BT', 'Cables 2M', 'Cables 50', 'Cargador Completo'],
};
export const COLORES_FUNDA = ['Rojo', 'Azul', 'Menta', 'Lila', 'Negro', 'Rosa'];
export const TIPOS_FUNDA   = ['Magsafe', 'Transparente', '3 piezas', 'Diseño hombre', 'Diseño mujer', 'Uso rudo', 'Color', 'Para personalizar'];

// El tianguis es el único local con precios a la vista (app.js: conPrecios true)
export const LOCAL_CON_PRECIOS = 'tianguis';

// ========== Precios (precios.js) ==========
export const PZS_POR_CAJA = 10;
export const PRECIOS_BASE = {
    micas:    { '9D': 5, '9H': 3, 'Privacidad': 13 },
    hidrogel: { privacidad: 330, otros: 180 },
};
export const micaPorCaja = tipo => tipo === '9D' || tipo === '9H';

export function aplicarPrecios(datos = {}) {
    return {
        micas:    { ...PRECIOS_BASE.micas,    ...datos.micas },
        hidrogel: { ...PRECIOS_BASE.hidrogel, ...datos.hidrogel },
    };
}

export function precioPorDefecto(category, tipo, precios = PRECIOS_BASE) {
    if (category === 'Micas') {
        const pieza = precios.micas[tipo];
        if (pieza == null) return 0;
        return micaPorCaja(tipo) ? pieza * PZS_POR_CAJA : pieza;
    }
    if (category === 'Hidrogel') return tipo === 'privacidad' ? precios.hidrogel.privacidad : precios.hidrogel.otros;
    return 0;
}

// ========== Historial de compras (lista-core.js) ==========
const REGISTRO_POR_CATEGORIA = {
    'Micas':  { col: 'micas_compras',  campoNombre: 'nombre' },
    'Fundas': { col: 'fundas_compras', campoNombre: 'modelo' },
};
export const REGISTRO_COMPARTIDO = { col: 'compras', campoNombre: 'nombre' };

export function specRegistro(category) {
    return REGISTRO_POR_CATEGORIA[category] ?? REGISTRO_COMPARTIDO;
}

export function normalizarNombre(nombreOriginal, aliasMap) {
    return aliasMap.get(claveNombre(nombreOriginal)) ?? nombreOriginal.trim();
}

export function tipoDeRegistro(product) {
    if (product.category === 'Fundas') return product.type || product.fundaTypes?.[0] || '';
    return product.type ?? '';
}

// Mes y año en hora de México: la app los toma del teléfono
export function mesYAnio(fecha) {
    const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', year: 'numeric', month: 'numeric' })
        .formatToParts(fecha);
    const de = tipo => Number(partes.find(p => p.type === tipo).value);
    return { mes: de('month'), año: de('year') };
}

// datosRegistro() de lista-core.js. `ahora` es un Date: el conector lo guarda
// como Timestamp, igual que ahoraTs() en la app.
export function datosRegistro(product, cantidad, { aliasMap, ahora, compradas = null }) {
    const spec = specRegistro(product.category);
    const datos = {
        [spec.campoNombre]:               normalizarNombre(product.name, aliasMap),
        [`${spec.campoNombre}_original`]: product.name,
        tipo:     tipoDeRegistro(product),
        precio:   product.price ?? 0,
        cantidad,
        local:    product.local,
        fecha:    ahora,
        ...mesYAnio(ahora),
        estado:   'pendiente',
    };
    if (product.category === 'Fundas') {
        datos.colores = compradas ? compradas.colores : (product.colors ?? []);
        datos.tipos   = compradas ? compradas.tipos   : (product.fundaTypes ?? []);
        const marca = marcaEfectiva(product);
        if (marca) datos.marca = marca;
    }
    if (spec.col === REGISTRO_COMPARTIDO.col) datos.categoria = product.category;
    return datos;
}

// ========== Armar el renglón (onAgregarProducto) ==========

const texto = v => (typeof v === 'string' ? v.trim() : '');

// Lo que pide lista_agregar → el `product` que arma la app al tocar «Agregar».
// Lanza un Error con un mensaje para el chat si algo no cuadra.
// Precio que se dice en el chat: unitario, en MXN, con centavos como mucho
export const PRECIO_MAXIMO = 100000;
export function leerPrecio(precio) {
    if (precio === undefined || precio === null) return undefined;
    if (typeof precio !== 'number' || !Number.isFinite(precio) || precio < 0 || precio > PRECIO_MAXIMO)
        throw new Error(`El precio tiene que ser un número de 0 a ${PRECIO_MAXIMO} (MXN, por unidad).`);
    return Math.round(precio * 100) / 100;
}

export function armarProducto({ local, categoria, nombre, tipo, colores, tipos, cantidad, marca, precio }, { precios = PRECIOS_BASE } = {}) {
    const name = texto(nombre);
    const precioDicho = leerPrecio(precio);
    if (!name) throw new Error('Falta el nombre (el modelo, p. ej. «a54» o «iPhone 15»).');
    if (!CATEGORIAS.includes(categoria)) throw new Error(`Categoría desconocida «${categoria}». Usa una de: ${CATEGORIAS.join(', ')}.`);

    const tiposValidos = TIPOS_POR_CATEGORIA[categoria];
    const type = texto(tipo);
    if (type && !tiposValidos?.includes(type))
        throw new Error(tiposValidos
            ? `Tipo «${type}» no existe en ${categoria}. Usa uno de: ${tiposValidos.join(', ')}.`
            : `${categoria} no lleva tipo.`);

    // Analytics cuenta micas por tipo y por modelo
    if (categoria === 'Micas' && !type) throw new Error('Las micas necesitan tipo: 9D, 9H o Privacidad.');
    if (categoria === 'Micas' && name.replace(/[\s.,;]+$/, '').includes(','))
        throw new Error('Un modelo por renglón: agrega cada mica por separado.');

    let colors = [], fundaTypes = [], quantity, piezas = null, marcaFinal = '';
    if (categoria === 'Fundas') {
        for (const { nombre: c } of colores ?? [])
            if (!COLORES_FUNDA.includes(c)) throw new Error(`Color «${c}» no existe. Usa uno de: ${COLORES_FUNDA.join(', ')}.`);
        for (const { nombre: t } of tipos ?? [])
            if (!TIPOS_FUNDA.includes(t)) throw new Error(`Tipo de funda «${t}» no existe. Usa uno de: ${TIPOS_FUNDA.join(', ')}.`);
        for (const { piezas: n = 1 } of [...(colores ?? []), ...(tipos ?? [])])
            if (!Number.isInteger(n) || n < 1) throw new Error('Las piezas de cada color o tipo van de 1 en adelante.');
        colors     = sumarPiezas(expandirPiezas(colores));
        fundaTypes = sumarPiezas(expandirPiezas(tipos));
        // Cada pieza, color o tipo, es una funda (lista-core.js)
        quantity = colors.length + fundaTypes.length;
        if (quantity < 1) throw new Error('En Fundas di al menos un color o un tipo, con sus piezas: la cantidad sale de ahí.');
        if (marca && !MARCAS.includes(marca)) throw new Error(`Marca «${marca}» no existe. Usa una de: ${MARCAS.join(', ')}.`);
        marcaFinal = marca || marcaDe(name) || '';
    } else {
        if (colores?.length || tipos?.length) throw new Error('Colores y tipos de funda solo van en Fundas.');
        if (!Number.isInteger(cantidad) || cantidad < 1) throw new Error('La cantidad tiene que ser un entero de 1 o más.');
        quantity = cantidad;
    }

    // En un local la 9D y la 9H se anotan en piezas y se compran por caja
    if (local !== LOCAL_CON_PRECIOS && categoria === 'Micas' && micaPorCaja(type)) {
        piezas   = quantity;
        quantity = Math.ceil(piezas / PZS_POR_CAJA);
    }

    return {
        name,
        price:      precioDicho ?? precioPorDefecto(categoria, type, precios),
        quantity,
        category:   categoria,
        type,
        colors,
        fundaTypes,
        ...(marcaFinal ? { marca: marcaFinal } : {}),
        ...(piezas ? { piezas } : {}),
    };
}

// ========== Renglones repetidos (buscarRepetido / sumarRenglones) ==========

export function buscarRepetido(items, product, local, aliasMap) {
    const opciones = { conAlias: product.category === 'Micas' };
    const modelo   = modeloCanonico(product.name, aliasMap, opciones);
    if (!modelo) return null;
    return items.find(p =>
        p.local === local &&
        !p.comprada &&
        p.category === product.category &&
        (p.type ?? '') === (product.type ?? '') &&
        marcaEfectiva(p) === marcaEfectiva(product) &&
        modeloCanonico(p.name, aliasMap, opciones) === modelo) ?? null;
}

export function sumarRenglones(viejo, nuevo) {
    if (viejo.category === 'Fundas') {
        const colors     = sumarPiezas(viejo.colors, nuevo.colors);
        const fundaTypes = sumarPiezas(viejo.fundaTypes, nuevo.fundaTypes);
        return { ...nuevo, colors, fundaTypes, quantity: piezasFundas(viejo) + piezasFundas(nuevo) };
    }
    if (viejo.piezas && nuevo.piezas) {
        const piezas = viejo.piezas + nuevo.piezas;
        return { ...nuevo, piezas, quantity: Math.ceil(piezas / PZS_POR_CAJA) };
    }
    const { piezas, ...sinPiezas } = nuevo;
    return { ...sinPiezas, quantity: viejo.quantity + nuevo.quantity };
}

// Lo que reemplazarRenglon() cambia en el renglón y en su registro. `BORRAR`
// es FieldValue.delete(): el campo va en la máscara y no en los datos.
export const BORRAR = Symbol('borrar');

export function cambiosReemplazo(viejo, nuevo) {
    const item = {
        quantity:   nuevo.quantity,
        price:      nuevo.price,
        colors:     nuevo.colors ?? [],
        fundaTypes: nuevo.fundaTypes ?? [],
        piezas:     nuevo.piezas ?? BORRAR,
        ...(viejo.category === 'Fundas' ? { marca: nuevo.marca ?? BORRAR } : {}),
    };
    const registro = {
        cantidad: nuevo.quantity,
        precio:   nuevo.price ?? 0,
        ...(viejo.category === 'Fundas' ? { colores: nuevo.colors ?? [], tipos: nuevo.fundaTypes ?? [] } : {}),
        ...(viejo.category === 'Fundas' && nuevo.marca ? { marca: nuevo.marca } : {}),
    };
    return { item, registro };
}

// ========== Compra parcial (comprarParcial) ==========
// `elegido` es un número, o en Fundas `{ colores, tipos }` con una entrada por pieza.
export function planCompraParcial(product, elegido) {
    const porVariante = typeof elegido === 'object' && elegido !== null;
    if (porVariante) {
        const compradas = { colores: elegido.colores ?? [], tipos: elegido.tipos ?? [] };
        // Que de verdad estén en el renglón
        const faltan = [
            ...quitarPiezas(compradas.colores, product.colors),
            ...quitarPiezas(compradas.tipos, product.fundaTypes),
        ];
        if (faltan.length) throw new Error(`El renglón no tiene esas piezas: ${textoPiezas(faltan)}. Tiene ${textoPiezas([...(product.colors ?? []), ...(product.fundaTypes ?? [])])}.`);
        const quedan = {
            colors:     quitarPiezas(product.colors, compradas.colores),
            fundaTypes: quitarPiezas(product.fundaTypes, compradas.tipos),
        };
        const cantidad = compradas.colores.length + compradas.tipos.length;
        return {
            compradas,
            cantidad,
            quedan,
            restante: Math.max(piezasFundas(product) - cantidad, quedan.colors.length + quedan.fundaTypes.length),
        };
    }
    return { compradas: null, cantidad: elegido, quedan: null, restante: product.quantity - elegido };
}

// ========== Validación (firestore.rules v6) ==========

const CAMPOS_ITEM = ['name', 'price', 'quantity', 'category', 'type', 'colors', 'fundaTypes',
    'piezas', 'local', 'comprada', 'creado', 'analyticsId', 'marca'];
const CAMPOS_ITEM_CAMBIO = ['quantity', 'price', 'colors', 'fundaTypes', 'piezas', 'analyticsId', 'comprada', 'marca'];
const CAMPOS_REGISTRO = ['nombre', 'nombre_original', 'modelo', 'modelo_original', 'tipo', 'precio', 'cantidad',
    'local', 'fecha', 'mes', 'año', 'estado', 'colores', 'tipos', 'categoria', 'comprado', 'anulado', 'marca'];

const REVISIONES_ITEM = {
    name: ['texto', 120], price: ['numero'], quantity: ['numero'], category: ['texto', 40], type: ['texto', 60],
    colors: ['lista', 500], fundaTypes: ['lista', 500], piezas: ['numero'], local: ['texto', 60],
    comprada: ['numeroONulo'], creado: ['numero'], analyticsId: ['texto', 60], marca: ['texto', 40],
};
const REVISIONES_REGISTRO = {
    nombre: ['texto', 120], nombre_original: ['texto', 120], modelo: ['texto', 120], modelo_original: ['texto', 120],
    tipo: ['texto', 60], precio: ['numero'], cantidad: ['numero'], local: ['texto', 60], fecha: ['fecha'],
    mes: ['numero'], año: ['numero'], estado: ['estado'], colores: ['lista', 500], tipos: ['lista', 500],
    categoria: ['texto', 40], comprado: ['fecha'], anulado: ['bool'], marca: ['texto', 40],
};

function revisar(campo, valor, [tipo, max]) {
    if (valor === BORRAR || valor === undefined) return true;
    switch (tipo) {
        case 'texto':       return typeof valor === 'string' && valor.length <= max;
        case 'numero':      return typeof valor === 'number' && Number.isFinite(valor);
        case 'numeroONulo': return valor === null || (typeof valor === 'number' && Number.isFinite(valor));
        case 'lista':       return Array.isArray(valor) && valor.length <= max && valor.every(v => typeof v === 'string');
        case 'fecha':       return valor instanceof Date && !Number.isNaN(valor.getTime());
        case 'bool':        return typeof valor === 'boolean';
        case 'estado':      return ['pendiente', 'comprado', 'anulado'].includes(valor);
        default:            return false;
    }
}

function validar(datos, permitidos, revisiones, que) {
    for (const k of Object.keys(datos)) {
        if (!permitidos.includes(k)) throw new Error(`${que}: el campo «${k}» no está permitido.`);
        if (!revisar(k, datos[k], revisiones[k])) throw new Error(`${que}: el campo «${k}» no tiene el tipo o tamaño válido.`);
    }
}

export function validarItemNuevo(d) {
    for (const k of ['name', 'category', 'local']) if (!(k in d)) throw new Error(`Renglón: falta «${k}».`);
    validar(d, CAMPOS_ITEM, REVISIONES_ITEM, 'Renglón');
}
export const validarCambioItem = d => validar(d, CAMPOS_ITEM_CAMBIO, REVISIONES_ITEM, 'Cambio al renglón');
export const validarRegistro   = d => validar(d, CAMPOS_REGISTRO, REVISIONES_REGISTRO, 'Registro');

// ========== Texto para el chat (lista_ver) ==========

export function detalleRenglon(p, conPrecios) {
    const cantidad = p.piezas
        ? (conPrecios ? `${p.quantity} caja${p.quantity === 1 ? '' : 's'} (${p.piezas} pzs)` : `${p.piezas} pzs (${p.quantity} caja${p.quantity === 1 ? '' : 's'})`)
        : `${p.quantity}`;
    const partes = [cantidad];
    if (p.category !== 'Fundas' && p.type) partes.push(p.type);
    if (p.category === 'Fundas') {
        const variantes = textoPiezas([...(p.colors ?? []), ...(p.fundaTypes ?? [])]);
        if (p.type) partes.push(p.type);
        if (variantes) partes.push(variantes);
    }
    if (conPrecios && p.price) partes.push(`$${p.price}`);
    return partes.join(' · ');
}

const porNombre = (a, b) => a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' });

// Lo pendiente de un local, por categoría; Fundas agrupadas por marca como en
// la app (renderFundasPorMarca). Subtotal solo donde hay precios (tianguis).
export function textoLista(items, { local, nombreLocal, categoria }) {
    const conPrecios = local === LOCAL_CON_PRECIOS;
    const pendientes = items.filter(p => p.local === local && !p.comprada && (!categoria || p.category === categoria));
    if (!pendientes.length) return `${nombreLocal}: no hay nada pendiente${categoria ? ` en ${categoria}` : ''}.`;

    const lineas = [`${nombreLocal} · pendiente`];
    let total = 0;
    for (const cat of [...CATEGORIAS, ...new Set(pendientes.map(p => p.category).filter(c => !CATEGORIAS.includes(c)))]) {
        const deCat = pendientes.filter(p => p.category === cat);
        if (!deCat.length) continue;
        const piezas   = deCat.reduce((n, p) => n + (p.quantity ?? 0), 0);
        const subtotal = deCat.reduce((n, p) => n + (p.price ?? 0) * (p.quantity ?? 0), 0);
        total += subtotal;
        lineas.push('', `## ${cat} · ${piezas} ${piezas === 1 ? 'pieza' : 'piezas'}${conPrecios ? ` · subtotal $${subtotal}` : ''}`);
        const renglon = p => `- ${p.name} · ${detalleRenglon(p, conPrecios)} [id ${p.id}]`;
        if (cat === 'Fundas') {
            const grupos = new Map();
            for (const p of deCat) {
                const marca = marcaEfectiva(p) || 'Sin marca';
                if (!grupos.has(marca)) grupos.set(marca, []);
                grupos.get(marca).push(p);
            }
            const orden = [...MARCAS, 'Sin marca', ...[...grupos.keys()].filter(m => !MARCAS.includes(m) && m !== 'Sin marca')];
            for (const marca of orden.filter(m => grupos.has(m))) {
                const deMarca = grupos.get(marca).sort(porNombre);
                const n = deMarca.reduce((s, p) => s + (p.quantity ?? 0), 0);
                lineas.push(`${marca} · ${n} ${n === 1 ? 'pieza' : 'piezas'}`, ...deMarca.map(renglon));
            }
        } else {
            lineas.push(...deCat.sort(porNombre).map(renglon));
        }
    }
    if (conPrecios) lineas.push('', `Total: $${total}`);
    return lineas.join('\n');
}

// ========== Ids ==========
// Como los de Firestore: 20 caracteres alfanuméricos
const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export function nuevoId() {
    const bytes = crypto.getRandomValues(new Uint8Array(20));
    return Array.from(bytes, b => ALFABETO[b % ALFABETO.length]).join('');
}

// Comparar nombres de locales sin acentos ni mayúsculas
export const claveLocal = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
