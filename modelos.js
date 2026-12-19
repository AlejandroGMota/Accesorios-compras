// Cómo se reconoce un modelo de celular a partir de lo que se escribe. Lo usan
// las listas (lista-core.js, para avisar de un renglón repetido) y Analytics
// (analytics.js, para agrupar las compras): las dos tienen que decidir igual
// que «15», «ip 15» e «iPhone 15» son el mismo y que «a15» es otro.
// Script clásico, sin import: se carga antes que quien lo use.

// Clave para comparar nombres: minúsculas, sin notas de encargo ("deja 50…",
// "encargó…"), sin teléfonos y sin puntuación sobrante. Así "E40," y "e40",
// o "Y9 prime" y "y9 prime", caen en el mismo modelo.
// En iPhone se quita el prefijo: "13", "ip 13", "ip13" e "iPhone 13" dan "13",
// y "13pm" / "ip13promax" / "iphone 13 pro max" dan "13 pro max".
// "op a38" es OPPO: se expande a "oppo a38". En Samsung se quita la marca:
// "Samsung A15" y "galaxy a15" dan "a15", que es como se suele anotar.
function claveNombre(nombre) {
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

// Convención de captura para modelos sin alias: "a24" / "s23 fe" a secas son
// Samsung; OPPO siempre lleva prefijo ("oppo a58", "op a38").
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

// aliases.csv como Map de clave → nombre normalizado. Las claves pasan por
// claveNombre, así "iPhone 15" encuentra el alias "15".
function parsearAliases(texto) {
    const map = new Map();
    texto.trim().split('\n').slice(1).forEach(linea => {
        const [alias, nombre] = linea.split(',').map(s => s.trim());
        if (!alias || !nombre) return;
        map.set(claveNombre(alias), nombre);
        // Registros viejos guardaron el nombre ya normalizado
        if (!map.has(claveNombre(nombre))) map.set(claveNombre(nombre), nombre);
    });
    return map;
}

// El modelo de un nombre escrito a mano. Con `conAlias`, los modelos que
// comparten mica se juntan («a15» y «a24» → «Samsung Galaxy A15/A24/A34»); eso
// solo vale para micas: una funda de A15 no le queda a un A24.
function modeloCanonico(nombre, aliasMap, { conAlias = true } = {}) {
    const clave = claveNombre(nombre);
    if (conAlias && aliasMap?.has(clave)) return aliasMap.get(clave);
    return modeloPorPatron(clave) ?? clave;
}

// ========== Marca de una funda ==========
// Orden en que salen las pastillas y los grupos de la lista de Fundas. Para
// cambiar el orden basta mover un nombre aquí. «Otra» es para lo que no entra
// en ninguna; lo que no se reconoce ni se elige se agrupa en «Sin marca».
const MARCAS = ['Samsung', 'iPhone', 'Xiaomi', 'Motorola', 'OPPO', 'Honor', 'Huawei', 'Otra'];

// Reglas sobre claveNombre(), en este orden (la primera que coincide gana).
// Sigue la convención de captura de arriba: «a58» a secas es Samsung; una OPPO
// se anota «oppo a58» / «op a58», o se cambia la pastilla al anotarla.
const REGLAS_MARCA = [
    ['Samsung',  /^(samsung|galaxy)\b|^[as] ?\d{1,2}s?\b|^m ?\d{2}\b|^z ?(flip|fold)/],
    ['iPhone',   /^(iphone|ip)\b|^(1\d|[4-9])( ?(pro max|pro|plus|mini|e))?$|^(1\d|[4-9]) ?(\+|\/)|^(x|xr|xs|xs ?max|se)(\/|$)/],
    ['Xiaomi',   /^(xiaomi|redmi|poco|mi)\b|^note ?\d|^\d{1,2} ?[ct]\b/],
    ['Motorola', /^(motorola|moto|edge|razr)\b|^[eg] ?\d{1,3}[a-z]*\b|\bfusion\b/],
    ['OPPO',     /^(oppo|reno)\b/],
    ['Honor',    /^(honor|magic)\b|^x ?\d{1,2}[a-z]?( ?(pro|lite))?$|^\d{2,3}( ?(pro|lite))?$/],
    ['Huawei',   /^(huawei|nova|mate)\b|^y ?\d{1,2}[a-z]?\b|^p ?\d{2}\b/],
];

// La marca que se deduce del nombre escrito, o null si no se reconoce.
// Nunca devuelve «Otra»: esa solo se elige a mano.
function marcaDe(nombre) {
    // Sin acentos: «60 fusión» es la misma Motorola que «60 fusion»
    const clave = claveNombre(nombre).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!clave) return null;
    for (const [marca, re] of REGLAS_MARCA) if (re.test(clave)) return marca;
    return null;
}

// La marca de un renglón de Fundas: la guardada y, si es un renglón de antes
// de que existiera el campo, la que se deduce de su nombre. '' si ninguna.
function marcaEfectiva(p) {
    if (p?.category !== 'Fundas') return '';
    return p.marca || marcaDe(p.name) || '';
}

// ¿El renglón nuevo es EXACTAMENTE el que ya estaba? Entonces Reescribir y
// Sumar dan lo mismo y no hay nada que preguntar (lista-core.js avisa «Ya está
// agregado exactamente así»). Se compara:
//   - nombre: sin distinguir mayúsculas, acentos ni espacios de más
//     («60 Fusion » = «60 fusion»), pero escrito igual: «ip 15» ≠ «iPhone 15»
//   - categoría, tipo, cantidad y piezas (micas de local)
//   - variantes (colores y tipos de funda): mismo conteo por variante, sin
//     importar el orden ni las mayúsculas («Negro ×3» ≠ «Negro ×2»)
//   - precio: solo con `conPrecio`, porque el local no lo ve ni lo captura
//   - marca (Fundas): la guardada o, en renglones viejos, la deducida
// Cualquier diferencia da false y se pregunta como siempre.
function renglonesIdenticos(viejo, nuevo, { conPrecio = true } = {}) {
    const texto = s => String(s ?? '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/\s+/g, ' ').trim();
    const numero = n => Number(n) || 0;
    // Sin Set: cada entrada es una pieza y las repetidas cuentan
    const variantes = p => [...(p.colors ?? []), ...(p.fundaTypes ?? [])].map(texto)
        .sort().join('|');

    return texto(viejo.name) === texto(nuevo.name)
        && viejo.category === nuevo.category
        && (viejo.type ?? '') === (nuevo.type ?? '')
        && numero(viejo.quantity) === numero(nuevo.quantity)
        && numero(viejo.piezas) === numero(nuevo.piezas)
        && variantes(viejo) === variantes(nuevo)
        && marcaEfectiva(viejo) === marcaEfectiva(nuevo)
        && (!conPrecio || numero(viejo.price) === numero(nuevo.price));
}

// ========== Piezas por variante (Fundas) ==========
// `colors` y `fundaTypes` (y `colores`/`tipos` en fundas_compras) llevan UNA
// entrada por pieza, y una variante se puede repetir: 3 negras y 2 rojas son
// ['Negro', 'Negro', 'Negro', 'Rojo', 'Rojo']. Así la forma de los datos no
// cambia, la cantidad sigue siendo colores + tipos y los renglones viejos (sin
// repetidos) se leen igual.

// [[variante, piezas], …] en el orden en que aparece cada variante por primera vez
function contarPiezas(lista) {
    const cuenta = new Map();
    for (const v of lista ?? []) cuenta.set(v, (cuenta.get(v) ?? 0) + 1);
    return [...cuenta];
}

// «Negro ×3, Rojo ×2»; la que va sola, sin «×1»
function textoPiezas(lista) {
    return contarPiezas(lista).map(([v, n]) => n > 1 ? `${v} ×${n}` : v).join(', ');
}

// Sumar dos renglones: Negro ×2 + Negro ×1 = Negro ×3, con las iguales juntas
function sumarPiezas(a, b) {
    return contarPiezas([...(a ?? []), ...(b ?? [])]).flatMap(([v, n]) => Array(n).fill(v));
}

// Lo que queda al comprar parte: se quita UNA entrada por cada pieza comprada
// («quitar ['Negro']» de 3 negras deja 2), no todas las de esa variante
function quitarPiezas(lista, quitar) {
    const falta = new Map(contarPiezas(quitar));
    return (lista ?? []).filter(v => {
        const n = falta.get(v) ?? 0;
        if (!n) return true;
        falta.set(v, n - 1);
        return false;
    });
}

// Piezas de un renglón de fundas. Lo normal es que la cantidad sea colores +
// tipos, pero la cantidad se puede escribir a mano (y así se hacía antes de
// las pastillas): «a15, 5 piezas, Negro + Rojo» son 5, no 2, y un renglón sin
// pastillas con cantidad 4 son 4, no 0. Las piezas sin variante cuentan igual.
function piezasFundas(p) {
    const variantes = (p?.colors?.length ?? 0) + (p?.fundaTypes?.length ?? 0);
    return Math.max(Math.round(Number(p?.quantity)) || 0, variantes);
}

// Sumar dos renglones de fundas sin perder las piezas que no tienen variante
function sumarFundas(viejo, nuevo) {
    return {
        colors:     sumarPiezas(viejo.colors, nuevo.colors),
        fundaTypes: sumarPiezas(viejo.fundaTypes, nuevo.fundaTypes),
        quantity:   piezasFundas(viejo) + piezasFundas(nuevo),
    };
}

// Lo que queda pendiente al comprar algunas piezas por variante
// (`compradas` = {colores, tipos}, una entrada por pieza)
function quedanFundas(product, compradas) {
    const colors     = quitarPiezas(product.colors, compradas.colores);
    const fundaTypes = quitarPiezas(product.fundaTypes, compradas.tipos);
    const compro     = (compradas.colores?.length ?? 0) + (compradas.tipos?.length ?? 0);
    return {
        colors,
        fundaTypes,
        quantity: Math.max(piezasFundas(product) - compro, colors.length + fundaTypes.length),
    };
}

// Para las pruebas con node (tests/); en el navegador no hace nada
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        claveNombre, modeloCanonico, parsearAliases, renglonesIdenticos,
        MARCAS, marcaDe, marcaEfectiva,
        contarPiezas, textoPiezas, sumarPiezas, quitarPiezas,
        piezasFundas, sumarFundas, quedanFundas,
    };
}
