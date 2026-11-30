# ADR 0012 — Ranuras: componentes como valor de una prop

- Estado: aceptada (2026-11-12)

## Contexto

Muchas librerías reciben componentes en props que no son `children`: `icon={<Icon />}`, `leadingIcon`, o un tipo de componente (`icon={ArrowLeft}`). El modelo solo permitía hijos, y los valores de prop (§9.4) no pueden contener un nodo, así que esos componentes no se podían armar en el lienzo.

## Decisión

Un nodo puede ocupar una **ranura** de su padre. Sigue estando en `children` del padre (así copiar, mover, eliminar, Capas y la papelera funcionan igual) y lleva un campo opcional `slot`:

```json
{ "slot": { "prop": "leadingIcon" } }
{ "slot": { "prop": "icon", "component": true } }
```

- El manifiesto marca cada prop que recibe un componente con `slot: "element" | "component"`. La extracción lo decide por el tipo real (un alias como `icon: IconType` cuenta; una función que devuelve un nodo es `component`), y por el texto del tipo si los tipos de React no están instalados junto a la librería.
- Las ranuras de un componente salen de su manifiesto: una prop `ReactNode` distinta de `children` recibe un elemento; una prop de tipo componente (`ComponentType`, `FC`) recibe un componente y lleva `component: true`.
- Al soltar un componente sobre otro que no acepta hijos, ocupa su primera ranura libre. Si no queda ninguna, va después, como antes. El inspector permite cambiarlo de ranura o sacarlo a hijo.
- Exportación: `prop={<Hijo />}` o `prop={() => <Hijo />}`. La importación reconoce las dos formas, y `parse(emit(x)) = x` se cumple con ranuras (prueba de propiedad).
- Vista previa: el nodo hijo se pasa en la prop; para un tipo de componente, envuelto en una función estable.

## Consecuencias

- `slot` es un campo opcional nuevo del nodo en el `.rnjb`. No requiere migración: los documentos anteriores no lo tienen. Una versión anterior de la plataforma rechaza un documento que lo use.
- Al reimportar, las ranuras quedan antes que los hijos, ordenadas por nombre de prop.
- Duplicar un nodo que ocupa una ranura se rechaza: la ranura admite un solo componente.
- Una prop de tipo componente recibe en la app las props que la librería le pase (tamaño, color); el nodo envuelto en `() => <Hijo />` las ignora y usa las suyas.
