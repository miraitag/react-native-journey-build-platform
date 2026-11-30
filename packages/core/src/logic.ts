import type { Draft } from 'immer';
import type { Command } from './commands.ts';
import type { CodeBlock, HookUsage, Screen, ScreenLogic } from './entities.ts';
import { ownerOf, type NodeOwner } from './components.ts';
import { RnjbError } from './errors.ts';
import { toCamelCase } from './naming.ts';

function hookOf(screen: Draft<NodeOwner>, hookId: string): Draft<HookUsage> {
  const hook = screen.logic.hooks.find((candidate) => candidate.id === hookId);
  if (!hook) throw new RnjbError('RNJB-608', { kind: 'hook', id: hookId });
  return hook;
}

const HOOK_NAME = /^use[A-Z0-9]/;

/** Hooks a hook depends on, i.e. the edges of the dependency graph (§14.2). */
export const hookDependencies = (hook: HookUsage, logic: ScreenLogic): string[] =>
  hook.dependencies.filter((id) => logic.hooks.some((other) => other.id === id));

/** `true` when following dependencies from `from` reaches `target` (including `from` itself). */
export function reaches(logic: ScreenLogic, from: string, target: string): boolean {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (id === target) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    const hook = logic.hooks.find((candidate) => candidate.id === id);
    if (hook) stack.push(...hook.dependencies);
  }
  return false;
}

export interface NewHookUsage {
  hook: string;
  library: string;
  version: string;
}

export const addHook =
  (screenId: string, input: NewHookUsage, onCreated?: (hookId: string) => void): Command =>
  (draft, { ids }) => {
    const screen = ownerOf(draft, screenId);
    if (!HOOK_NAME.test(input.hook)) {
      throw new RnjbError('RNJB-609', { kind: 'hook', name: input.hook });
    }
    const id = ids.next();
    screen.logic.hooks.push({
      id,
      hook: input.hook,
      library: input.library,
      version: input.version,
      bindings: {},
      dependencies: [],
    });
    onCreated?.(id);
  };

export const removeHook =
  (screenId: string, hookId: string): Command =>
  (draft) => {
    const screen = ownerOf(draft, screenId);
    hookOf(screen, hookId);
    screen.logic.hooks = screen.logic.hooks.filter((hook) => hook.id !== hookId);
    for (const hook of screen.logic.hooks) {
      hook.dependencies = hook.dependencies.filter((id) => id !== hookId);
    }
  };

/**
 * Moves a hook to `index` in the screen's order. Hooks run in this order, so a hook never ends up
 * before one it depends on (RNJB-603).
 */
export const moveHookTo =
  (screenId: string, hookId: string, index: number): Command =>
  (draft) => {
    const { hooks } = ownerOf(draft, screenId).logic;
    const from = hooks.findIndex((hook) => hook.id === hookId);
    if (from < 0) throw new RnjbError('RNJB-608', { kind: 'hook', id: hookId });
    const to = Math.max(0, Math.min(index, hooks.length - 1));
    if (to === from) return;
    const order = hooks.map((hook) => hook.id);
    order.splice(to, 0, ...order.splice(from, 1));
    for (const hook of hooks) {
      const at = order.indexOf(hook.id);
      const late = hook.dependencies.find((id) => order.indexOf(id) > at);
      if (late) throw new RnjbError('RNJB-603', { id: late });
    }
    const [moved] = hooks.splice(from, 1) as [Draft<HookUsage>];
    hooks.splice(to, 0, moved);
  };

/** Moves a hook one place up (`-1`) or down (`1`); see `moveHookTo`. */
export const moveHook =
  (screenId: string, hookId: string, offset: -1 | 1): Command =>
  (draft, context) => {
    const index = ownerOf(draft, screenId).logic.hooks.findIndex((hook) => hook.id === hookId);
    if (index < 0) throw new RnjbError('RNJB-608', { kind: 'hook', id: hookId });
    const to = index + offset;
    if (to < 0 || to >= ownerOf(draft, screenId).logic.hooks.length) return;
    moveHookTo(screenId, hookId, to)(draft, context);
  };

/** Characters a hook result name can use; `$` is left out so `\b` finds the name in code. */
export const RESULT_NAME = /^[A-Za-z_]\w*$/;

const RESERVED = new Set(
  'await break case catch class const continue debugger default delete do else enum export extends false finally for function if implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof undefined var void while with yield'.split(
    ' ',
  ),
);

/** A name the code can use for a hook result: an identifier that is not a reserved word. */
export const isResultName = (name: string): boolean =>
  RESULT_NAME.test(name) && !RESERVED.has(name);

export interface HookPatch {
  /** Name of the result; `''` goes back to the derived one. */
  name?: string;
  version?: string;
  bindings?: Record<string, string>;
  /** Ids of other hooks of the same screen; a cycle is rejected with RNJB-603. */
  dependencies?: string[];
}

export const updateHook =
  (screenId: string, hookId: string, patch: HookPatch): Command =>
  (draft) => {
    const screen = ownerOf(draft, screenId);
    const hook = hookOf(screen, hookId);
    if (patch.name !== undefined) {
      const name = patch.name.trim();
      if (name === '') delete hook.name;
      else if (!isResultName(name)) throw new RnjbError('RNJB-609', { kind: 'name', name });
      else hook.name = name;
    }
    if (patch.version !== undefined) hook.version = patch.version;
    if (patch.bindings) {
      for (const [name, value] of Object.entries(patch.bindings)) {
        if (name.trim() === '' || value.trim() === '') {
          throw new RnjbError('RNJB-609', { kind: 'binding', name });
        }
      }
      hook.bindings = { ...patch.bindings };
      const order = Object.keys(patch.bindings);
      if (order.length > 1) hook.argOrder = order;
      else delete hook.argOrder;
    }
    if (patch.dependencies) {
      const unique = [...new Set(patch.dependencies)];
      for (const id of unique) {
        hookOf(screen, id);
        if (id === hookId || reaches(screen.logic as ScreenLogic, id, hookId)) {
          throw new RnjbError('RNJB-603', { id });
        }
      }
      hook.dependencies = unique;
    }
  };

/** Sets or clears (with `undefined`) the code of an effect. It is stored, never executed. */
export const setHookBody =
  (screenId: string, hookId: string, body: Pick<CodeBlock, 'source'> | undefined): Command =>
  (draft) => {
    const hook = hookOf(ownerOf(draft, screenId), hookId);
    if (body === undefined || body.source.trim() === '') delete hook.body;
    else hook.body = { language: 'ts', source: body.source, imports: hook.body?.imports ?? [] };
  };

/** React's own effect hooks: `useEffect(() => { … }, [deps])`, never a value. */
const REACT_EFFECTS = new Set(['useEffect', 'useLayoutEffect', 'useInsertionEffect']);

/**
 * A hook used as an effect: it runs code and returns nothing, so it is written with its body (or
 * an empty one) and gets no result variable.
 */
export const isEffectUsage = (hook: HookUsage): boolean =>
  hook.body !== undefined ||
  (hook.library === 'react' &&
    REACT_EFFECTS.has(hook.hook) &&
    Object.keys(hook.bindings).length === 0);

/** React state hooks: their result is written `const [count, setCount] = useState(…)`. */
const STATE_HOOKS = new Set(['useState', 'useReducer']);

export const isStateHook = (hook: HookUsage): boolean =>
  hook.library === 'react' && STATE_HOOKS.has(hook.hook);

/** The setter of a state hook result: `count` → `setCount`. */
export const setterOf = (variable: string): string =>
  `set${variable.charAt(0).toUpperCase()}${variable.slice(1)}`;

/** The names a hook leaves in its owner's scope: its result variable and, for state, its setter. */
export function hookNames(owner: Pick<Screen, 'logic'>, hookId: string): string[] {
  const variable = hookVariables(owner).get(hookId);
  const hook = owner.logic.hooks.find((candidate) => candidate.id === hookId);
  if (!variable || !hook) return [];
  return isStateHook(hook) ? [variable, setterOf(variable)] : [variable];
}

/** Argument values in call order: `argOrder` first, then any binding it does not list. */
export const hookArguments = (hook: HookUsage): string[] =>
  [...new Set([...(hook.argOrder ?? []), ...Object.keys(hook.bindings)])]
    .filter((name) => Object.hasOwn(hook.bindings, name))
    .map((name) => hook.bindings[name] as string);

/** The screen line of a hook that returns a value: `const [count, setCount] = useState(0);`. */
export const hookDeclaration = (hook: HookUsage, variable: string): string => {
  const call = `${hook.hook}(${hookArguments(hook).join(', ')})`;
  return isStateHook(hook)
    ? `const [${variable}, ${setterOf(variable)}] = ${call};`
    : `const ${variable} = ${call};`;
};

/** Names the generated screen already uses; a hook result never takes one of them. */
const VIEW_MODEL_NAMES = [
  'handlers',
  'uiState',
  'form',
  'routeParams',
  'navigation',
  'route',
  'styles',
];

const wordsOf = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'screen';

/**
 * The variable that holds each hook's result in the generated screen, by hook id (`useCart`
 * → `cartResult`, then `cartResult2`…). One per id, so dependencies point at the right one when a
 * hook repeats; the editor shows the same names so a prop can read them.
 */
export function hookVariables(
  screen: Pick<Screen, 'logic'>,
  /** Other names in the screen's scope (actions, `goTo` functions) a result must not take. */
  reserved: Iterable<string> = [],
): Map<string, string> {
  // The hooks it imports too: `const useState = useState()` would read itself.
  const names = new Set([
    ...VIEW_MODEL_NAMES,
    ...reserved,
    ...screen.logic.hooks.map((hook) => hook.hook),
  ]);
  const variables = new Map<string, string>();
  for (const hook of screen.logic.hooks) {
    if (!hook.hook || !hook.library || isEffectUsage(hook)) continue;
    // A name saved before the stricter check (`class`) falls back to the derived one.
    const base =
      hook.name !== undefined && isResultName(hook.name)
        ? hook.name
        : `${toCamelCase(wordsOf(hook.hook.replace(/^use/, '')))}Result`;
    let variable = base;
    const taken = (name: string) =>
      names.has(name) || (isStateHook(hook) && names.has(setterOf(name)));
    for (let n = 2; taken(variable); n += 1) variable = `${base}${n}`;
    names.add(variable);
    if (isStateHook(hook)) names.add(setterOf(variable));
    variables.set(hook.id, variable);
  }
  return variables;
}
