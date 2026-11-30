# Componentes enlazados — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un journey guarda sus propios componentes (nodos, props marcadas y hooks); las pantallas
usan instancias enlazadas; el export escribe cada componente como `<nombre>.tsx` + `<nombre>.props.ts`
en la carpeta de pantalla o la compartida.

**Architecture:** Un componente tiene la forma de una pantalla (`rootId`, `nodes`, `logic`) más
`props`. Los comandos encuentran pantallas y componentes con un único `ownerOf`, así que insertar,
mover, editar props y añadir hooks funcionan dentro de un componente sin código nuevo. Una instancia es
un `ComponentNode` con `instanceOf`, y una prop marcada es una binding `{ source: 'prop' }`: los ~30
sitios que distinguen tipos de nodo y los 5 `switch` de valores no cambian de forma.

**Tech Stack:** TypeScript, immer, zod, vitest, React, Playwright, pnpm/turbo.

**Spec:** `docs/superpowers/specs/2026-11-29-screen-components-design.md` (Parte 2). Este plan se
desvía del modelo del spec (`InstanceNode` con `kind: 'instance'` y `PropValue { type: 'prop' }`) a
favor de `instanceOf` y `source: 'prop'`: mismo comportamiento y formato de export, una fracción del
código tocado.

## Global Constraints

- Campos nuevos opcionales: `RnjbDocument.components?`, `ComponentNode.instanceOf?`; `formatVersion`
  no cambia y los `.rnjb` actuales abren igual.
- El orden de props de un componente es un array (`props: ComponentProp[]`); `canonicalize` ordena las
  claves de objetos.
- Carpeta de export: usado en 1 pantalla → `{screens}/<pantalla>/components/<nombre>/`; en 2 o más, o
  `shared: true` → `{screens}/components/<nombre>/`. Archivos y carpetas en kebab-case (`fileNameCase`).
- `<nombre>.props.ts`: `export interface <Nombre>Props { … }`. `<nombre>.tsx`:
  `export const <Nombre> = ({ a, b }: <Nombre>Props) => { …hooks; return (…); };`.
- Nada se vuelve prop sin que el usuario lo marque.
- Un hook vive en la pantalla o en un componente; el view model solo integra el `ui-state` y sus
  acciones.
- La vista previa nunca ejecuta código del documento (ADR 0005).
- Textos de usuario en es y en (`MessageKey`). Sin nombres de equipo en el repo.
- Commits en forma commitlint (`Feat(Core): …`) con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Renombrar una prop del componente con instancias que ya tienen valor: el valor sigue en todas las
   instancias con el nombre nuevo. → Task 2, test `renaming a prop renames it in every instance`.
2. Un componente que pasa de 1 a 2 pantallas cambia de carpeta y las dos pantallas lo importan con la
   ruta relativa correcta. → Task 3, test `a component used by two screens goes to the shared folder`.
3. Un `.rnjb` con una instancia cuyo componente no existe (editado a mano) no abre roto: el esquema lo
   rechaza con un error de ruta legible. → Task 1, test del esquema.
4. Deshacer «Crear componente» devuelve los nodos originales con sus ids. → Task 2, test de
   `createComponent` + undo.
5. Una instancia sin valor para una prop: el export no escribe el atributo y la vista previa muestra
   `{title}`. → Task 3 y Task 4.

---

### Task 1: Modelo de componente y `ownerOf`

**Files:**

- Modify: `packages/core/src/entities.ts`, `packages/document-schema/src/schema.ts`
- Modify: `packages/core/src/commands.ts:92`, `packages/core/src/logic.ts:7`, `packages/core/src/fragment.ts:57` (las tres copias de `screenOf`)
- Test: `packages/core/src/components.test.ts` (nuevo), `packages/document-schema/src/rnjb-file.test.ts`

**Interfaces:**

- Produces (core):

  ```ts
  interface ComponentProp { name: string; type: 'string' | 'number' | 'boolean' | 'function' | 'unknown' }
  interface JourneyComponent extends Omit<Screen, 'states'> { props: ComponentProp[]; shared?: boolean; origin?: string }
  // ComponentNode gains: instanceOf?: string   (id de JourneyComponent; children siempre [])
  // BindingSource gains: 'prop'                ({ type:'binding', source:'prop', path:'title' })
  // RnjbDocument gains: components?: JourneyComponent[]
  export function ownerOf(draft: Draft<RnjbDocument>, id: string): Draft<Screen | JourneyComponent>  // RNJB-602 si no existe
  export const instancesOf = (doc: RnjbDocument, componentId: string): { screenId: string; nodeId: string }[]
  ```

  Las tres funciones `screenOf` privadas se sustituyen por `ownerOf` (un componente se trata como una
  pantalla sin `states`; donde un comando lea `states`, usa `?? []`).

- [ ] **Step 1: Tests que fallan**

```ts
it('finds a component like a screen', () => {
  // doc con components: [{ id: 'c1', name: 'OfferCard', rootId: 'r', nodes: {r: View}, logic: {hooks: [], blocks: []}, props: [] }]
  // insertNode('c1', 'r', 0, Text) aplica sobre el componente
  expect(next.components?.[0]?.nodes.r?.children).toHaveLength(1);
});
it('lists the instances of a component', () => {
  expect(instancesOf(doc, 'c1')).toEqual([{ screenId: 's1', nodeId: 'i1' }]);
});
```

Esquema (`rnjb-file.test.ts`): un documento con `instanceOf: 'missing'` se rechaza; una binding
`source: 'prop'` fuera de un componente se rechaza; una con nombre no declarado en `props` se
rechaza; una instancia con `children` no vacío se rechaza; nombres de componente repetidos se
rechazan.

- [ ] **Step 2: Ver que fallan** — `pnpm --filter @rnjb/core --filter @rnjb/document-schema test` → FAIL.
- [ ] **Step 3: Implementar** tipos, `componentSchema` (mismas reglas de nodos que `screenSchema`,
      `props` con nombres válidos según `isResultName` y únicos, nombre PascalCase `^[A-Z][A-Za-z0-9]*$`),
      las validaciones de Step 1 en el `superRefine` del documento, y `ownerOf` / `instancesOf`.
- [ ] **Step 4: Pasar** — `pnpm --filter @rnjb/core --filter @rnjb/document-schema --filter @rnjb/codegen test && pnpm typecheck` → PASS.
- [ ] **Step 5: Commit** — `Feat(Core): Journey components share the screen shape`.

### Task 2: Comandos de componentes

**Files:**

- Create: `packages/core/src/components.ts` (exportado desde `index.ts`)
- Test: `packages/core/src/components.test.ts`

**Interfaces:**

- Consumes: `ownerOf`, `instancesOf`, `extractFragment` (fragment.ts), `isResultName` (logic.ts).
- Produces (todos `Command`):
  ```ts
  createComponent(ownerId: string, nodeIds: string[], name: string, onCreated?: (componentId: string, instanceId: string) => void)
  insertInstance(ownerId: string, parentId: string, index: number, componentId: string, onCreated?: (nodeId: string) => void)
  insertComponentFromBlock(ownerId: string, parentId: string, index: number, block: { key: string; name: string; rootId: string; nodes: Record<string, DocumentNode> }, onCreated?: (nodeId: string) => void)
  exposeProp(componentId: string, nodeId: string, propName: string, name: string)
  unexposeProp(componentId: string, name: string)
  renameComponent(componentId: string, name: string)
  renameComponentProp(componentId: string, from: string, to: string)
  setComponentShared(componentId: string, shared: boolean)
  detachInstance(ownerId: string, nodeId: string)
  removeComponent(componentId: string)            // RNJB-609 si tiene instancias
  moveHookToOwner(fromOwnerId: string, hookId: string, toOwnerId: string)
  ```

Reglas que fijan los tests:

- `createComponent`: un solo nodo raíz seleccionado (si son varios, se envuelven en un `View` como
  `wrapNodes`); los nodos pasan al componente con sus ids; en su lugar queda una instancia con el mismo
  `layout`/`spacing` del raíz. Componente con `props: []`.
- `insertComponentFromBlock`: reutiliza el componente con `origin === block.key`; si no existe, lo crea
  con ids nuevos y `origin: block.key`, nombre PascalCase del bloque (único con sufijo `2`, `3`…).
- `exposeProp`: el valor actual del prop del nodo pasa a `instance.props[name]` en **cada** instancia;
  el nodo queda `{type:'binding', source:'prop', path: name}`; el tipo se deduce del valor (literal
  string/number/boolean → ese tipo; `binding handler` → `'function'`; resto → `'unknown'`).
- `unexposeProp`: el nodo recupera el valor de la primera instancia (o se borra el prop si no hay); se
  quita de `props` y de todas las instancias.
- `detachInstance`: copia los nodos del componente con ids nuevos, sustituye cada binding `prop` por el
  valor de la instancia, y reemplaza la instancia por esa copia.
- `moveHookToOwner`: mueve el `HookUsage` (sin dependencias cruzadas: si tiene dependencias o es
  dependencia de otro, RNJB-603).

- [ ] **Step 1: Tests que fallan** (uno por regla):
      `creates a component from a node and leaves an instance`, `undo of createComponent restores the nodes`,
      `a block inserted twice reuses one component`, `exposing a prop moves its value to every instance`,
      `renaming a prop renames it in every instance`, `unexposing restores the first instance's value`,
      `detaching copies the nodes with the instance values`, `a component with instances cannot be removed`,
      `a hook moves from the screen to a component`.
- [ ] **Step 2: Ver que fallan** — `pnpm --filter @rnjb/core test -- components` → FAIL.
- [ ] **Step 3: Implementar** en `components.ts`.
- [ ] **Step 4: Pasar** — `pnpm --filter @rnjb/core test && pnpm typecheck` → PASS.
- [ ] **Step 5: Commit** — `Feat(Core): Create, insert, expose and detach journey components`.

### Task 3: Export de componentes

**Files:**

- Modify: `packages/codegen/src/emit.ts` (`emitNode`, `propOf`, `emitProject`, `EmitResult`)
- Test: `packages/codegen/src/emit.test.ts`, snapshot

**Interfaces:**

- Consumes: `JourneyComponent`, `instancesOf`, `hookDeclaration`, `hookVariables`.
- Produces: `EmitResult.componentFiles: Record<componentId, { component: string; props: string }>`
  (rutas), usado por el diálogo de código en Task 6.

Reglas: una instancia se emite `<Nombre a={…} />` con `propOf` de sus valores (props sin valor no se
escriben) e import relativo al archivo del componente; una binding `prop` se emite `{name}` (en texto
hijo `{name}`); el archivo del componente usa el mismo `emitNode`, su propio `StyleSheet`, imports y
sus `logic.hooks`/`logic.blocks` como la pantalla; `<nombre>.props.ts` con tipos `string`, `number`,
`boolean`, `() => void`, `unknown`. Un componente sin instancias no se exporta.

- [ ] **Step 1: Tests que fallan**

```ts
it('writes a component used by one screen next to that screen', () => {
  expect(files).toHaveProperty('src/private/presentation/screens/inicio/components/offer-card/offer-card.tsx');
  expect(propsFile).toContain('export interface OfferCardProps {\n  title: string;\n  onPress: () => void;\n}');
  expect(componentFile).toContain('export const OfferCard = ({ onPress, title }: OfferCardProps) =>');
  expect(screenFile).toContain("import { OfferCard } from './components/offer-card/offer-card';");
  expect(screenFile).toContain('<OfferCard onPress={goToDetalle} title="Hola" />');
});
it('a component used by two screens goes to the shared folder', () => {
  expect(files).toHaveProperty('src/private/presentation/screens/components/offer-card/offer-card.tsx');
  expect(detalleScreen).toContain("from '../components/offer-card/offer-card'");
});
it('a component keeps its own hooks', () => {
  expect(componentFile).toMatch(/const \[open, setOpen\] = useState\(false\);[\s\S]*return \(/);
  expect(screenFile).not.toContain('useState(false)');
});
it('an instance without a value for a prop omits the attribute', () => { … });
```

(Las rutas exactas salen de `folders.screens` del perfil `feature-library`; el test las toma de
`screenFiles` para no duplicarlas.)

- [ ] **Step 2: Ver que fallan** — `pnpm --filter @rnjb/codegen test` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Pasar** — `pnpm --filter @rnjb/codegen --filter @rnjb/local-service test && pnpm typecheck`; `-u` del snapshot solo si el diff no cambia nada de plantillas sin componentes (debe quedar igual).
- [ ] **Step 5: Commit** — `Feat(Codegen): Export journey components as their own files`.

### Task 4: Vista previa de instancias

**Files:**

- Modify: `packages/preview-runtime/src/scene.ts` (`buildScene`, `SceneOptions`), `apps/web/src/editor/PreviewFrame.tsx:243`
- Test: `packages/preview-runtime/src/scene.test.ts`

**Interfaces:**

- Produces: `SceneOptions.components?: readonly JourneyComponent[]`; `buildScene` expande cada nodo con
  `instanceOf` en los nodos de su componente, resolviendo `source:'prop'` con el valor de la instancia
  (sin valor → `{title}`). Los nodos expandidos llevan el id de la instancia para la selección (un clic
  dentro selecciona la instancia).

- [ ] **Step 1: Tests** — `expands an instance with its prop values`, `a missing prop shows its name`,
      `a missing component renders nothing and does not throw`.
- [ ] **Step 2–4:** RED → implementar → `pnpm --filter @rnjb/preview-runtime --filter @rnjb/web test` PASS.
- [ ] **Step 5: Commit** — `Feat(Preview): Instances show their component`.

### Task 5: Tablero, Capas e Inspector

**Files:**

- Modify: `apps/web/src/editor/Board.tsx` (frames ~L165), `LeftPanel.tsx` (LayerTree), `Inspector.tsx`, `PropsEditor.tsx` (menú 🔗), `kinds.tsx` (añadir `'component'` a `Kind`, forma ◇ — rombo hueco)
- Modify: `packages/i18n/src/es.ts`, `en.ts`; tokens si hace falta un `--kind-component`
- Test: `apps/web/e2e/components.spec.ts` (nuevo)

Comportamiento:

- Tablero: después de las pantallas, un marco por componente con instancias, etiqueta `◇ <Nombre> · <N> usos`.
  Doble clic en una instancia selecciona el marco de su componente.
- Capas: una instancia es una fila ◇ sin hijos; en el marco del componente se ven sus nodos y su grupo
  Lógica (mismo LayerTree, porque `ownerOf` resuelve el componente).
- Inspector de instancia: un campo por `component.props` (mismo editor de valores, con 🔗).
- Inspector de un nodo dentro de un componente: el menú 🔗 suma «Hacer prop del componente» (pide un
  nombre) y una prop ya marcada muestra `{title}` con «Dejar fija».
- «Crear componente» (menú de nodo en `node-actions.ts` y paleta de comandos) sobre la selección →
  pide nombre → `createComponent`. «Separar del componente» en una instancia → `detachInstance`.

- [ ] **Step 1: e2e que falla** (Mini 19): seleccionar el Chip, «Crear componente» con nombre
      `OfferCard`, en el marco ◇ marcar `label` del Chip como prop `title`, en la instancia poner `"Hola"`,
      y ver `Hola` en el lienzo y la etiqueta `◇ OfferCard · 1 uso`; «Separar del componente» deja el Chip
      con `Hola` y sin marco ◇.
- [ ] **Step 2–4:** RED → implementar → `pnpm typecheck && pnpm lint && pnpm test && (cd apps/web && npx playwright test)` PASS.
- [ ] **Step 5: Commit** — `Feat(Web): Edit components and their instances`.

### Task 6: Soltar bloques, ubicar hooks y ver el código de componentes

**Files:**

- Modify: `apps/web/src/editor/CommandPalette.tsx` o el menú contextual de nodos (`node-actions.ts`), `BlocksPanel.tsx`, `catalog-drag.ts`, `LogicPanel.tsx`, `CodePreview.tsx`, `docs/guia-de-uso.md`
- Test: `apps/web/e2e/components.spec.ts`

Comportamiento:

- Soltar un bloque de la biblioteca → `insertComponentFromBlock` (instancia enlazada).
- Lógica: el encabezado dice dónde viven los hooks («en la pantalla Inicio» / «en el componente
  OfferCard»); cada hook tiene «Mover a…» con la pantalla y los componentes que esa pantalla usa →
  `moveHookToOwner`. El catálogo de Hooks añade al dueño seleccionado (pantalla o componente).
- «Ver código»: una pestaña por componente usado (`<nombre>.tsx`, `<nombre>.props.ts`, con ruta) desde
  `componentFiles`; abrirlo desde un marco ◇ muestra los archivos del componente.
- Guía: sección «Componentes» con crear, marcar props, separar, dónde se exportan y dónde viven sus hooks.

- [ ] **Step 1: e2e que falla**: soltar un bloque dos veces (un
      solo marco ◇ con 2 usos), mover un `useState` de la pantalla al componente y verlo en la pestaña del
      componente en «Ver código».
- [ ] **Step 2–4:** RED → implementar → suites completas + Playwright PASS.
- [ ] **Step 5: Commit** — `Feat(Web): Drop blocks as instances, place hooks and show component code`.
