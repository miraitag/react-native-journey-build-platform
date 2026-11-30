# Pantallas como las escribe el equipo: hooks en la pantalla y componentes enlazados

Fecha: 2026-11-29 · Estado: aprobado (2026-11-29)

## Intención

Armar una pantalla en la plataforma con agilidad y que el código exportado salga como lo escribe el
equipo a mano. Los proyectos de referencia (dos feature libraries locales con el perfil
`feature-library`) muestran dos diferencias con lo que exporta hoy la plataforma:

1. **Los hooks de UI viven en la pantalla.** `*.screen.tsx` llama a `useState`, `useEffect`,
   `useFocusEffect`, `useCallback` y `useForm`. El view model solo tiene `uiState`, el gateway y las
   acciones (`getAccounts`). Hoy la plataforma pone todos los hooks y el `useForm` en el view model.
2. **Las partes repetibles son subcomponentes.** Cada uno en su carpeta, con `<nombre>.tsx` y
   `<nombre>.props.ts` (`export interface OfferSummaryCardProps`):
   - de una pantalla: `screens/<pantalla>/components/<nombre>/`
   - compartidos: `screens/components/<nombre>/`

   Hoy un bloque se copia como nodos sueltos y se exporta dentro de la pantalla.

## Objetivos

- Los hooks añadidos en Lógica y el `useForm` del formulario se exportan en el `.screen.tsx`.
- Un bloque insertado queda **enlazado**: el journey guarda un componente y la pantalla, instancias.
  Editar el componente cambia todas sus instancias.
- El usuario **marca** qué valores del componente son props, con nombre.
- El componente se exporta como `<nombre>.tsx` + `<nombre>.props.ts`, en la carpeta de pantalla o la
  compartida según su uso.
- El `.rnjb` sigue bastando por sí solo para reconstruir el proyecto.
- **Cada hook vive donde se usa: en la pantalla o en un componente del journey** (los componentes que
  no vienen de la librería de UI son bloques). En Lógica y en Capas se ve dónde vive cada hook y se
  puede elegir o cambiar: añadir un hook a la pantalla o al componente, y moverlo entre ellos. Los
  hooks de un componente se exportan dentro de su `<nombre>.tsx`; el view model solo integra el
  `ui-state` y las acciones que lo cambian o llaman a APIs.

## No objetivos (por ahora)

- Props automáticas: nada se vuelve prop sin que el usuario lo marque.
- Variantes o sobrescrituras de nodos internos por instancia (solo los valores de sus props).
- Componentes anidados dentro de otros componentes.
- Importar subcomponentes existentes desde código (`parse.ts`).

## Anti-objetivos

- Un `.rnjb` que dependa de un pack del workspace para abrirse o exportarse.
- Exportar dos componentes distintos para lo que el usuario cree que es el mismo.
- Romper journeys existentes: los bloques ya insertados como nodos siguen siendo nodos.

## Restricciones

- Formato `.rnjb` con esquema zod estricto; los campos nuevos son opcionales para que los archivos
  actuales sigan abriendo sin migración (`formatVersion` no cambia).
- Comandos immer (`Command = (draft, ctx) => void`), con deshacer.
- El proyecto es genérico: nada de nombres de equipo en el repo; las rutas salen del perfil.
- La vista previa nunca ejecuta código del documento (ADR 0005).
- El orden de claves de objetos no se conserva al guardar (`canonicalize` ordena): todo lo que dependa
  del orden va en arrays.

## Enfoques considerados

- **A. Componentes como sección propia del journey (elegido).** `components` en el documento,
  nodo instancia en la pantalla, edición en un marco propio del tablero. El modelo dice la verdad
  (uno y sus instancias) y el export sale directo. Cuesta generalizar el editor a «pantalla o
  componente».
- **B. Componentes como pantallas especiales.** Reutiliza casi todo, pero arrastra estados,
  navegación, conexiones y view model, que habría que excluir en muchos sitios.
- **C. Copias sincronizadas.** Vista previa gratis, pero la sincronía es frágil y el `.rnjb` crece.
  Contradice el requisito de que queden enlazados.

El usuario eligió A.

## Diseño

### Parte 1: hooks en la pantalla

- `emitViewModel` deja de emitir `screen.logic.hooks`, el `useForm` y los bloques de código de
  `logic.blocks` (funciones auxiliares que solo usan los hooks y las expresiones de la pantalla).
  Conserva `uiState`, gateways y los handlers que cambian el estado o llaman a APIs.
- **La navegación va en la pantalla, y solo en la pantalla.** `useNavigation`, `useRoute` (los
  `routeParams`) y una función por conexión (`const goToDetalle = () => navigation.navigate('Detalle');`,
  con `nextParams` cuando la ruta los recibe) se emiten en `emitScreen`. El view model no importa
  nada de `@react-navigation`.
- Una prop enlazada a un handler cuyo nombre es el de una conexión (`goToDetalle`) se emite como la
  función local de la pantalla (`onPress={goToDetalle}`); el resto sigue saliendo del view model.
- `emitScreen` emite, en el cuerpo del componente y antes del `return`, en este orden: el `useForm`
  del primer formulario, los hooks en su orden de ejecución (`hookDeclaration`, efectos con su
  cuerpo y dependencias), y desestructura del view model solo lo que el JSX o los hooks leen.
- Los argumentos de un hook pueden leer cosas del view model (`uiState`, `handlers`): esas raíces se
  añaden a la desestructuración.
- `rootsUsed` deja de buscar nombres de hooks en el view model; `form` y los resultados de hooks son
  locales de la pantalla.
- Vista previa de código (`CodePreview`, `hook-lines.ts`): la declaración de cada hook se busca en
  la pantalla, no en el view model. El chip «línea N» apunta a la pestaña Pantalla.
- Textos de la guía y de Lógica que dicen «en el view model» pasan a decir «en la pantalla».

### Parte 2: componentes enlazados

**Modelo (core + document-schema)**

> Implementado (plan 2026-11-30) con `ComponentNode.instanceOf` en lugar de `InstanceNode`, y
> `{ type: 'binding', source: 'prop', path }` en lugar de `{ type: 'prop' }`: mismo comportamiento,
> menos código tocado. El componente tiene la forma de una pantalla (`rootId`, `nodes`, `logic`).

```ts
interface JourneyComponent {
  id: string;
  name: string; // PascalCase: OfferSummaryCard
  rootId: string;
  nodes: Record<string, DocumentNode>;
  props: ComponentProp[]; // array: el orden es el de la interfaz exportada
  shared?: boolean; // fijado como general aunque lo use una sola pantalla
}
interface ComponentProp {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'function' | 'unknown';
}

// Nuevo nodo de pantalla
interface InstanceNode {
  id: string;
  kind: 'instance';
  name?: string;
  componentId: string;
  props: Record<string, PropValue>; // valores por nombre de prop
  layout: Layout;
  spacing: Spacing;
  children: [];
}

// Nuevo PropValue, solo válido dentro de los nodos de un componente
{
  type: 'prop';
  name: string;
}
```

- `RnjbDocument.components?: JourneyComponent[]`.
- Validación: `componentId` existe, `{type:'prop'}` solo dentro de componentes y con un nombre
  declarado, nombres de props únicos e identificadores válidos (`isResultName`), nombre del componente
  único en el journey.

**Comandos**

- `createComponent(screenId, nodeIds, name)`: convierte la selección en un componente y la reemplaza
  por una instancia (equivalente a «Crear componente» de Figma).
- `insertComponentFromBlock(screenId, parentId, index, block)`: al soltar un bloque de la biblioteca,
  reutiliza el componente del journey con el mismo origen (`origin: blockKey`) o lo crea.
- `exposeProp(componentId, nodeId, propName, name)`: el valor actual pasa a ser el valor de la prop en
  cada instancia existente y el nodo interno queda `{type:'prop', name}`. `unexposeProp` hace lo
  contrario con el valor de la primera instancia.
- `setInstanceProp`, `renameComponent`, `renameComponentProp` (renombra también en instancias),
  `detachInstance` (vuelve a nodos sueltos), `removeComponent` (solo sin instancias), `setShared`.

**Editor**

- Catálogo de bloques: soltar crea una instancia enlazada. Un menú contextual sobre la selección
  ofrece «Crear componente».
- Tablero: cada componente del journey aparece como un marco más, marcado ◇, con su nombre y el
  número de instancias. Doble clic en una instancia abre su componente.
- Capas: una instancia se muestra como una sola fila ◇ sin hijos editables; dentro del marco del
  componente se ven sus nodos.
- Inspector: en una instancia, un campo por prop declarada (mismo editor de valores que hoy, con 🔗).
  En un nodo dentro de un componente, el menú 🔗 suma «Hacer prop del componente» con un nombre; una
  prop ya marcada se muestra como `{title}` con opción «Dejar fija».
- Vista previa: `buildScene` expande cada instancia en los nodos de su componente, sustituyendo
  `{type:'prop'}` por el valor de la instancia; todo sigue siendo solo para mostrar.

**Export (codegen)**

- Carpeta: una pantalla que lo usa → `{screens}/<pantalla>/components/<nombre>/`; dos o más, o
  `shared` → `{screens}/components/<nombre>/`. Nombres de archivo con `fileNameCase` del perfil.
- `<nombre>.props.ts`: `export interface <Nombre>Props { … }` con las props en su orden.
- `<nombre>.tsx`: `export const <Nombre> = ({ a, b }: <Nombre>Props) => (…)`, con su propio
  `StyleSheet.create` e imports, usando el mismo `emitNode`.
- Una prop `{type:'prop'}` se emite como `{name}`; en un texto hijo, `{name}`.
- En la pantalla, una instancia se emite como `<Nombre a={…} b={…} />` con el import relativo
  correcto; sus valores usan el `propOf` de siempre.
- `screenFiles` y la vista previa de código incluyen los archivos de componentes: el diálogo
  «Ver código» de una pantalla suma una pestaña por cada componente que usa (`<nombre>.tsx` y
  `<nombre>.props.ts`, con su ruta), y el marco ◇ de un componente abre el mismo diálogo en ellos.

### Compatibilidad

- Documentos sin `components` abren y exportan igual.
- Bloques insertados antes siguen siendo nodos; «Crear componente» los puede convertir.
- Los packs de bloques no cambian de formato.

## Orden de entrega

1. Parte 1 completa, con pruebas de emit, la vista previa de código y la guía. Es independiente y
   corta.
2. Parte 2, en cortes que se pueden usar uno a uno:
   1. modelo, comandos y export (con pruebas de round-trip y de carpetas);
   2. vista previa e instancias en tablero y Capas;
   3. edición del componente y «Hacer prop del componente»;
   4. «Crear componente» desde la selección y soltar bloques como instancias.

## Decisiones que tomé yo (revísalas)

- Dónde va el componente se decide por uso, con `shared` para fijarlo como general.
- El tipo de cada prop se deduce del valor que tenía al marcarse (texto, número, sí/no, función por
  un handler, `unknown` si no se sabe), y se puede cambiar.
- Un bloque de la biblioteca insertado dos veces reutiliza el mismo componente del journey.
- `removeComponent` exige que no queden instancias; para quitarlas, «Separar» (detach) o borrarlas.
- Un componente tiene su propia `logic.hooks` (mismo `HookUsage`); sus props marcadas y sus hooks
  son lo que su JSX puede leer. Mover un hook de la pantalla a un componente lo quita de la pantalla.
- Carpetas y archivos en kebab-case (`offer-summary-card/offer-summary-card.tsx`), según
  `fileNameCase` del perfil; los proyectos de referencia mezclan `summaryRow` y `offer-summary-card`.
- Un proyecto ya exportado verá, en su próximo export, los hooks moverse del view model a la
  pantalla: el plan de export lo mostrará como cambios en los dos archivos (o conflicto si se editaron
  a mano), como cualquier otro cambio.

## Para quien lo construya

- Cómo generalizar Board/PreviewFrame/Inspector a «pantalla o componente» (una interfaz mínima con
  `nodes` y `rootId` parece suficiente).
- Textos exactos de i18n y la forma visual del marco ◇, dentro del lenguaje de `KindMark`.
- Cómo se muestran los errores de validación nuevos en Problemas.
