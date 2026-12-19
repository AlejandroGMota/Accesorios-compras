# Propuesta: agrupar Fundas por marca y modelo

> Estado: **propuesta para decidir**, no implementación. Nada de esto cambia la app todavía.
> Fecha: 2026-12-19 · Rama `duet/agrupar-por-marca`

## Resumen

**Recomendación: opción B.** Guardar un campo `marca` en cada renglón de Fundas, elegido con pastillas como los colores y **prellenado solo** a partir del nombre. El modelo sigue siendo el nombre que ya se escribe, con sugerencias de lo anotado antes. Lo viejo sin marca se agrupa al vuelo con la misma función que prellena, así que no hace falta migración para empezar.

Por qué: es lo que menos cambia la captura (un toque de más, y casi siempre ya viene marcado), no toca `firestore.rules`, funciona sin señal y la lista de marcas cambia con un deploy, que es como ya se manejan los colores y tipos.

## Lo que pidió Enrique (2026-12-14)

- Al anotar una funda, indicar la **marca** y, si se puede, el **modelo**.
- La lista se ve **agrupada por marca** y, dentro, **ordenada por modelo**.
- Primero Fundas; otras categorías después, si funciona.
- Marcas en orden de las que más se venden.
- **Lo ya anotado sin marca no se pierde.**

## Cómo está hoy

- Cada renglón es un documento de `items` con `name`, `category`, `colors`, `fundaTypes`, `quantity`, `local`, etc. No hay marca.
- El **nombre ya es el modelo** («60 fusion», «a27», «13 c»). `modelos.js` lo normaliza (`claveNombre`, `modeloCanonico`) para encontrar repetidos y para Analytics.
- `analytics/aliases.csv` está pensado para **micas**: junta modelos que comparten mica («Samsung Galaxy A15/A24/A34»). Para fundas no sirve como modelo, pero **la primera palabra sí da la marca**.
- La lista de Fundas se pinta plana en `#fundasList` por orden de creación (`renderAllProducts` → `addProductToDOM`).
- `firestore.rules`: `items` y `fundas_compras` tienen `allow read, write: if true`, sin validar campos.

## Opciones

### A. Marca deducida del nombre, sin campo nuevo

Una función `marcaDe(nombre)` en `modelos.js` deduce la marca con reglas sobre `claveNombre()`. La lista agrupa por ese resultado; lo que no reconoce cae en «Sin marca».

- **A favor:** cero cambios en la captura, cero cambios en Firestore, lo viejo se agrupa desde el primer día.
- **En contra:** se equivoca en los casos ambiguos y no hay forma de corregirlo desde la app. Ejemplo real: por la convención de `modelos.js`, «a58» a secas es Samsung, pero si alguien anota así una OPPO A58, queda en Samsung para siempre.
- Prueba hecha con 259 claves de `aliases.csv` (todas menos las 3 que apuntan a «Redmi Note 9/Samsung A11», que mezcla dos marcas): **241 aciertos (93 %)**. Las fallas son casi todas combinadas con diagonal («g35/g75», «e32/40», «7/8/se») y las OPPO sin prefijo («a58», «a40»). Con los modelos de fundas que aparecen en la lista de diciembre acierta todos: «60 fusion» → Motorola, «x9d» → Honor, «a27», «a56», «a16», «s26 fe» → Samsung, «13 c» → Xiaomi.

### B. Campo `marca` en el renglón, prellenado con A (recomendada)

Al elegir «Fundas» aparece un grupo de pastillas **Marca** (una sola), igual que «Colores». Al escribir el nombre, `marcaDe()` marca la pastilla sola; se puede cambiar con un toque. Se guarda `marca` en el documento de `items` (y en `fundas_compras`, para que Analytics pueda contar por marca después).

- **A favor:** corrige los errores de A sin perder lo automático; la marca queda guardada y no depende de que las reglas de deducción no cambien; sigue funcionando sin señal; no toca reglas.
- **En contra:** un campo más que mantener en `guardarNuevo`, `reemplazarRenglon` y en la comparación de repetidos (una funda de «a58» Samsung y otra OPPO no son la misma).
- **Modelo:** texto libre, que es el nombre de siempre, con un `<datalist>` de sugerencias sacado de los renglones de esa marca. Un selector cerrado obligaría a mantener un catálogo de modelos antes de poder anotar un celular nuevo, y en temporada eso estorba.

### C. Catálogo de marcas y modelos en Firestore

Un documento `config/marcas` con `{ marca: [modelos…] }`, editable desde `admin.html`. La captura usa selectores cerrados de marca y modelo.

- **A favor:** la lista de marcas y modelos se cambia sin deploy; los modelos quedan escritos igual siempre, lo que mejora Analytics.
- **En contra:** es el más trabajo (pantalla en admin, carga y caché sin señal, qué hacer cuando el modelo no está). Un modelo nuevo no se puede anotar hasta que alguien con cuenta de admin lo agregue.
- **Reglas:** `config/{docId}` ya es `read: true, write: esAdmin()`, así que **no necesitaría reglas nuevas**; solo confirmar que `config/marcas` queda bajo esa regla.

| | A. Deducida | **B. Campo + prellenado** | C. Catálogo |
|---|---|---|---|
| Cambio en la captura | Ninguno | Un grupo de pastillas | Dos selectores |
| Corrige errores | No | Sí | Sí |
| Firestore | Nada | `marca` en `items` y `fundas_compras` | `config/marcas` + `marca`/`modelo` |
| `firestore.rules` | Nada | Nada hoy | Nada (cae en `config`) |
| Lo viejo | Se agrupa solo | Se agrupa con A al vuelo | Migración o «Sin marca» |
| Esfuerzo | Chico | Medio | Grande |

## Impacto en Firestore y en `firestore.rules` (opción B)

- `items/{id}`: campo nuevo opcional `marca: string`. Los renglones viejos no lo tienen y no pasa nada.
- `fundas_compras/{id}`: campo nuevo opcional `marca` en `datosRegistro()` para Fundas.
- `firestore.rules`: **sin cambios**. Ambas colecciones son `allow read, write: if true` y no validan campos. Si algún día se agrega validación de esquema a `items`, hay que incluir `marca`.
- Índices: ninguno. La agrupación se hace en el teléfono con lo que ya trae el `onSnapshot`.

## Lista inicial de marcas

Orden propuesto, con la cuenta de **modelos distintos** de cada marca en `analytics/aliases.csv`:

1. **Samsung** (27)
2. **iPhone** (20)
3. **Xiaomi**, incluye Redmi y POCO (16)
4. **Motorola** (14)
5. **OPPO** (7, contando «Reno 7 Lite»)
6. **Honor** (6)
7. **Huawei** (3)
8. **Otra**

**Ojo:** esa cuenta sale de los modelos registrados para **micas**, no de las ventas de fundas. Las ventas de fundas viven en Firestore (`fundas_ventas`, `fundas_compras`), y desde aquí no las pude leer porque requieren la config real de Firebase. Antes de fijar el orden conviene abrir **Analytics › Fundas**, ver el ranking por modelo y reordenar. Vivo y ZTE no aparecen en `aliases.csv`; si se venden, van antes de «Otra».

## Cómo se vería la lista

- Dentro de «Fundas», un subtítulo por marca en el orden de arriba, solo las que tienen algo pendiente, con su número de piezas.
- Dentro de cada marca, los renglones ordenados por nombre con `localeCompare(…, 'es', { numeric: true })`, para que «a16» vaya antes que «a27» y «g24» antes que «g85».
- Al final, «Sin marca» con lo que no se reconoció.
- El subtotal de Fundas no cambia.

Boceto estático, **no final**: `docs/boceto-agrupar-por-marca.html` (se abre en el navegador, sin Firebase ni datos reales).

## Plan de migración

1. **Sin migración al principio.** Lo viejo sin `marca` se agrupa con `marcaDe(name)` al pintar. Nada se escribe, nada se pierde.
2. Después de una o dos semanas, ver cuántos renglones quedan en «Sin marca». Si son pocos, se corrigen a mano desde la app.
3. **Opcional:** una página de una sola vez, al estilo de `migrar.html` / `migrar.js`, que muestre cada renglón pendiente de Fundas con la marca deducida, deje corregirla y escriba `marca` en lote (`db.batch()`, máximo 400 por lote como en `migrar.js`). Solo para renglones sin palomear; lo ya comprado no hace falta.
4. `fundas_compras` viejo no se toca: Analytics puede deducir la marca con `marcaDe(modelo)` cuando falte el campo.

## Qué tocaría la implementación (opción B)

- `modelos.js`: `marcaDe(nombre)` y la lista `MARCAS` en orden, con pruebas en `tests/`.
- `index.html` y `local.html`: grupo de pastillas `#fundaMarcas` junto a `#fundaColors`.
- `lista-core.js`: prellenado al escribir el nombre; `marca` en el producto, en `guardarNuevo`, `reemplazarRenglon` y `buscarRepetido`; `fundasList` pintada por grupos.
- `style.css`: subtítulo de grupo.
- `global.js` (opcional): agrupar también por marca en la vista global.
- `deploy.yml`: nada, mientras no se agreguen archivos nuevos al sitio.

## Para decidir

1. ¿Opción B, o empezar con A y agregar el campo después?
2. ¿El orden de marcas se queda fijo en código o se saca del ranking de Analytics?
3. ¿«a58» a secas sigue siendo Samsung, como dice la convención de `modelos.js`?
4. ¿Se agrupa también la vista global (`global.html`) o solo las listas?
