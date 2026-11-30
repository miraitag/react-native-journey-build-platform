# Hooks en la pantalla — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que los hooks de Lógica, el `useForm`, los bloques de código y toda la navegación se
exporten en el `.screen.tsx`, que el `.view-model.ts` quede solo con el estado de la UI y los handlers
que cambian estado o llaman a APIs, y que «Ver código» lo muestre así.

**Architecture:** El cambio vive en `packages/codegen/src/emit.ts`: la emisión de hooks, formulario y
bloques pasa de `emitViewModel` a `emitScreen`, y la pantalla desestructura del view model solo lo
que su JSX, sus hooks y sus bloques leen. En la web, `CodePreview` y `hook-lines.ts` buscan las
declaraciones en la pantalla.

**Tech Stack:** TypeScript, vitest, Playwright, pnpm/turbo.

**Spec:** `docs/superpowers/specs/2026-11-29-screen-components-design.md` (Parte 1). La Parte 2
(componentes enlazados) tendrá su propio plan.

## Global Constraints

- El view model conserva `uiState`, gateways y los handlers que cambian estado o llaman a APIs; nada
  más. No importa nada de `@react-navigation`.
- La navegación va solo en la pantalla: `useNavigation`, `useRoute` y las funciones `goTo<Ruta>`.
- El view model devuelve sus acciones sueltas, sin objeto `handlers`:
  `return { onConfirmDelete, uiState };` y la pantalla escribe `onPress={onConfirmDelete}`.
- Orden dentro de `export function <Pascal>Screen()`: desestructuración del view model, navegación
  (`navigation`, `routeParams`, funciones `goTo`), `useForm`, hooks en su orden de ejecución,
  `return (…)`.
- Las líneas de hooks salen de `hookDeclaration(hook, variable)` (core) y los efectos con el formato
  actual: `useX(() => {…}, [deps]);`.
- Textos de usuario en es y en, tipados (`MessageKey`).
- Sin nombres de equipo en el repo.

## Review Focus

1. Un efecto que llama a una acción del view model (`load()`): la pantalla desestructura `load`
   (tras la Task 2; en la Task 1 aún es `handlers.load()` → `handlers`). → Task 1, test `screen hooks read what they need from the view model`.
2. Un argumento que lee el estado (`useMemo(() => uiState.status, [uiState])`): se desestructura
   `uiState`. → mismo test.
3. Un efecto que llama a una función de `logic.blocks`: la función está en el archivo de pantalla. →
   Task 1, test `logic blocks travel with the hooks`.
4. Una pantalla con formulario y sin campos vinculados: `useForm` en la pantalla, el view model sin
   import de `react-hook-form` y sin `form` en su `return`. → Task 1, test del formulario.
5. El conteo «usos en la pantalla» no debe contar la línea de la declaración ni las dependencias de
   un efecto, solo el JSX. → Task 3, test `hookUses counts only JSX lines`.
6. Un botón enlazado a la acción de una conexión con parámetros: `onPress={goToDetalle}` llama a la
   función local, que recibe `nextParams`. → Task 2, test `navigation lives only in the screen`.
7. Un efecto que navega (`goToDetalle();` en su cuerpo): la función ya está declarada antes del hook.
   → Task 2, mismo test (orden de líneas).

---

### Task 1: Emitir hooks, formulario y bloques en la pantalla

**Files:**

- Modify: `packages/codegen/src/emit.ts` (`emitViewModel` ~L513-620, `rootsUsed` ~L366, `emitScreen`
  ~L648, llamada en `emitProject` ~L921)
- Test: `packages/codegen/src/emit.test.ts`, snapshot `packages/codegen/src/__snapshots__/emit.test.ts.snap`

**Interfaces:**

- Consumes: `hookDeclaration`, `hookVariables`, `isEffectUsage`, `isStateHook`, `setterOf` de `@rnjb/core`.
- Produces: `emitScreen(doc: RnjbDocument, screen: Screen, pascal: string, missing: MissingCodec[], paths: ScreenPaths, layout: Layout, exposed: readonly string[], libraries: readonly LibraryPack[]): string`
  (recibe `doc` en vez de `form`; el formulario es `doc.forms.find(f => f.screenId === screen.id)`).
  El archivo de pantalla generado contiene las líneas de hooks con la sangría de dos espacios que
  buscará Task 2.

- [ ] **Step 1: Ajustar el test existente y escribir los nuevos (fallan)**

En el test que construye `wired` (`emit.test.ts` ~L230-290) cambiar las expectativas:

```ts
expect(screenFile).toContain('const { handlers, uiState } = useInicioScreenViewModel();'); // lo que lea
expect(screenFile).toContain('const [count, setCount] = useState(0);');
expect(screenFile).toContain('useEffect(() => {}, [windowdimensionsResult]);');
expect(screenFile).toMatch(/const form = useForm<\w+FormFields>\(\{/);
expect(viewModel).not.toContain('useState(0)');
expect(viewModel).not.toContain('useForm');
expect(viewModel).not.toMatch(/return \{[^}]*\bform\b/);
```

(La primera línea se ajusta a lo que el JSX de `wired` lee de verdad; lo fijo es que `form`,
`count` y `windowdimensionsResult` ya no salen del view model.)

Tests nuevos en el mismo `describe`:

```ts
it('screen hooks read what they need from the view model', () => {
  // useEffect con body `handlers.load();` y useMemo con bindings { factory: '() => uiState.status', deps: '[uiState]' }
  expect(screenFile).toMatch(/const \{ handlers, uiState \} = use\w+ScreenViewModel\(\);/);
  expect(screenFile.indexOf('ScreenViewModel()')).toBeLessThan(screenFile.indexOf('useMemo('));
});

it('logic blocks travel with the hooks', () => {
  // logic.blocks = [{ language: 'ts', source: 'function track() {}', imports: [] }], effect body `track();`
  expect(screenFile).toContain('function track() {}');
  expect(viewModel).not.toContain('function track() {}');
});
```

- [ ] **Step 2: Ver que fallan**

Run: `pnpm --filter @rnjb/codegen test -- emit.test.ts`
Expected: FAIL en las expectativas nuevas (los hooks siguen en el view model).

- [ ] **Step 3: Mover la emisión**

- Sacar de `emitViewModel` el bloque del formulario (`useForm`, imports de `react-hook-form`,
  `yupResolver`, schema y form model), el bucle de hooks y `blocks`. `useState` se sigue importando
  para `uiState`. `exposed` queda con `handlers`, `uiState` y `routeParams` cuando aplique.
- En `emitScreen(doc, …)`: con el `imports` de la pantalla, emitir los bloques entre los imports y la
  función (igual que hacía el view model), y dentro de la función, después de la desestructuración,
  las líneas del formulario y de los hooks.
- `rootsUsed(screen, exposed, boundFields)` deja de añadir `form` y nombres de hooks; además busca
  los nombres de `exposed` en los argumentos de los hooks, sus cuerpos y los bloques
  (`hookArguments`, `hook.body.source`, `block.source`), con el mismo regex que ya usa.
- El aviso `missing` de `form.watch` sin formulario se mantiene.

- [ ] **Step 4: Actualizar el snapshot y pasar todo**

Run: `pnpm --filter @rnjb/codegen test -- -u` y revisar el diff del `.snap`: solo deben moverse
hooks/`useForm`/bloques del view model a la pantalla.
Run: `pnpm --filter @rnjb/codegen --filter @rnjb/local-service test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/codegen/src
git commit -m "feat(codegen): emit hooks, form and logic blocks in the screen"
```

### Task 2: La navegación, solo en la pantalla

**Files:**

- Modify: `packages/codegen/src/emit.ts` (`goTo`, `useNavigation`, `useRoute` en `emitViewModel`
  ~L531-560; `propOf` caso `binding` ~L243; `emitScreen`)
- Test: `packages/codegen/src/emit.test.ts`, snapshot

**Interfaces:**

- Consumes: `emitScreen(doc, …)` de Task 1.
- Produces: el set de nombres `goTo<Ruta>` de la pantalla, que `propOf` usa para emitir esas
  bindings como nombre local. `rootsUsed` ya no añade `routeParams` desde el view model.

- [ ] **Step 1: Test que falla**

```ts
it('navigation lives only in the screen', () => {
  // `doc` tiene conexión Inicio → Detalle; en Inicio, un Button con onPress = { type: 'binding', source: 'handler', path: 'goToDetalle' }
  // y un useEffect con body `goToDetalle();`
  expect(viewModel).not.toContain('@react-navigation');
  expect(viewModel).not.toContain('goToDetalle');
  expect(screenFile).toContain('const navigation = useNavigation<NativeStackNavigationProp<');
  expect(screenFile).toContain("const goToDetalle = () => navigation.navigate('Detalle');");
  expect(screenFile).toContain('onPress={goToDetalle}');
  expect(screenFile.indexOf('const goToDetalle')).toBeLessThan(screenFile.indexOf('useEffect('));
});

// Los tests de la Task 1 que esperan `handlers` pasan a esperar las acciones sueltas
// (`const { load, uiState } = …`, cuerpo `load();`).
it('view model actions are returned one by one', () => {
  // en Inicio, un Button con onPress = { type: 'binding', source: 'handler', path: 'onConfirm' }
  expect(viewModel).not.toContain('const handlers');
  expect(viewModel).toMatch(/return \{[^}]*\bonConfirm\b[^}]*\}/);
  expect(screenFile).toMatch(/const \{[^}]*\bonConfirm\b[^}]*\} = useInicioScreenViewModel\(\);/);
  expect(screenFile).toContain('onPress={onConfirm}');
});
```

Más una expectativa para una ruta con params: `const goToResultado = (nextParams: RouteProp<…>['params']) => navigation.navigate('Resultado', nextParams);`
y `const { params: routeParams } = useRoute<…>();` en la pantalla que los recibe.

- [ ] **Step 2: Ver que falla**

Run: `pnpm --filter @rnjb/codegen test -- emit.test.ts` → FAIL.

- [ ] **Step 3: Implementar**

- Mover `goTo`, `useNavigation`, `useRoute` y sus imports/tipos de `emitViewModel` a `emitScreen`.
  `handlerLines` del view model solo con `handlerNames(screen)` que no sean `goTo`.
- `propOf`: toda binding `handler` se emite `${name}={${path}}` (sin `handlers.`): o es una función
  `goTo` local de la pantalla o una acción que la pantalla desestructura del view model. `param` se
  emite `routeParams.x`, que ahora es local de la pantalla.
- `emitViewModel` ya no crea `const handlers = {…}`: cada acción es `const onX = () => undefined;` (o
  `useCallback`, como hoy si lo hubiera) y el `return` las lista sueltas, ordenadas, junto a `uiState`.
- `rootsUsed` añade a la desestructuración cada acción del view model que el JSX, los hooks o los
  bloques usan; `handlers` desaparece de `BINDING_ROOTS`. Un `expression` o cuerpo de hook que aún
  escriba `handlers.x` no se reescribe (se documenta en la guía).

- [ ] **Step 4: Snapshot y pruebas**

Run: `pnpm --filter @rnjb/codegen test -- -u` (revisar el diff: la navegación pasa del view model a la
pantalla) y `pnpm --filter @rnjb/codegen --filter @rnjb/local-service test` → PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/codegen/src
git commit -m "feat(codegen): navigation lives only in the screen"
```

### Task 3: «Ver código» muestra los hooks en la pantalla

**Files:**

- Modify: `apps/web/src/editor/hook-lines.ts`, `apps/web/src/editor/CodePreview.tsx`
- Modify: `docs/guia-de-uso.md` (L99 y L102), comentario de `apps/web/src/editor/prop-sources.ts`
- Test: `apps/web/src/editor/hook-lines.test.ts`, `apps/web/e2e/code-preview.spec.ts`

**Interfaces:**

- Consumes: el archivo de pantalla de Task 1 (`preview.files[preview.paths.screen]`).
- Produces: `hookDeclarations(code: string, screen: Screen): Map<string, number>` (misma firma, ahora
  sobre la pantalla) y nueva `hookUses(code: string, screen: Screen): Map<string, number>` — por id de
  hook, el número de líneas que lo leen a partir de la línea `  return (`.

- [ ] **Step 1: Tests que fallan**

En `hook-lines.test.ts`, con un código de pantalla que tenga la declaración, un
`useEffect(() => {}, [count]);` y `<Chip label={count} />` dentro del `return (`:

```ts
it('hookUses counts only JSX lines', () => {
  expect(hookUses(code, screen).get('count')).toBe(1);
});
```

En `code-preview.spec.ts`: el diálogo abre en la pestaña Pantalla y ahí están la declaración y el uso:

```ts
await expect(dialog.getByRole('radio', { name: 'Pantalla' })).toBeChecked();
await expect(dialog.getByText('const [count, setCount] = useState(0);')).toBeVisible();
await expect(dialog.getByText('<Chip label={count} />')).toBeVisible();
await expect(
  dialog.getByRole('button', { name: /count\s*línea \d+ · usos en la pantalla: 1/ }),
).toBeVisible();
```

- [ ] **Step 2: Ver que fallan**

Run: `pnpm --filter @rnjb/web test -- hook-lines` → FAIL (`hookUses` no existe).

- [ ] **Step 3: Implementar**

- `hookUses` en `hook-lines.ts` reutiliza `hookReads` y filtra por línea posterior al primer
  `/^\s*return \(/`.
- `CodePreview`: estado inicial `file = 'screen'`; `declarations` sobre el código de pantalla; las
  marcas de declaración y de uso se pintan en la pestaña Pantalla; el chip usa `hookUses` y al
  pulsarlo va a `'screen'`. Quitar el filtro `ScreenViewModel\(`.
- Guía L99: «Cada hook está marcado: dónde se declara en la pantalla (`línea 7`) y en qué líneas la
  usa su JSX. Los hooks, el formulario, los bloques de código y la navegación van en la pantalla; el
  view model guarda el estado de la UI y las acciones que lo cambian o llaman a APIs.» L102: «Al exportar, el hook se declara en la
  pantalla.» (quitar «la pantalla lo recibe del view model; un hook que ningún nodo usa vive solo en el
  view model»).

- [ ] **Step 4: Pasar todo**

Run: `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test`
Run: `cd apps/web && npx playwright test`
Expected: todo PASS (64 e2e).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/editor docs/guia-de-uso.md apps/web/e2e/code-preview.spec.ts
git commit -m "feat(web): code preview shows hooks where the screen declares them"
```
