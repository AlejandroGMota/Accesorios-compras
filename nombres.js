// Cómo se muestra el nombre de un local: «santa gertrudis» → «Santa Gertrudis».
// Solo cambia lo que se ve. En Firestore el nombre queda como se escribió, y
// Renombrar sigue proponiendo ese texto.

// Palabras de unión que van en minúscula salvo al inicio: «Plaza de la Fuente».
const UNIONES_NOMBRE = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'en']);

// Sube la primera letra de cada palabra y deja el resto como está, para no
// romper siglas («CDMX») ni nombres escritos a propósito («McDonald's»).
function nombreLocalVisible(nombre) {
    const partes = String(nombre ?? '').trim().split(/(\s+)/);
    let palabra = 0;
    return partes.map(p => {
        if (!p || /^\s+$/.test(p)) return p;
        const esPrimera = palabra++ === 0;
        if (!esPrimera && UNIONES_NOMBRE.has(p.toLocaleLowerCase('es'))) return p.toLocaleLowerCase('es');
        return p.charAt(0).toLocaleUpperCase('es') + p.slice(1);
    }).join('');
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { nombreLocalVisible };
}
