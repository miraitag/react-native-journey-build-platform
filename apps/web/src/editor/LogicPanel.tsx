import {
  Suspense,
  lazy,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from 'react';
import {
  ArrowRightLeft,
  CircleAlert,
  Code2,
  FileCode2,
  GripVertical,
  Plus,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  hookDeclaration,
  hookVariables,
  isEffectUsage,
  instancesOf,
  isStateHook,
  moveHookTo,
  moveHookToOwner,
  setterOf,
  removeHook,
  setHookBody,
  updateHook,
  type Command,
  type HookUsage,
  type RnjbDocument,
  type Screen,
} from '@rnjb/core';
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  Select,
  Spinner,
  Switch,
  cx,
} from '@rnjb/ui';
import { useT } from '../app/preferences.ts';
import { CommitInput } from './CommitInput.tsx';
import {
  addHookTo,
  useHookDefinitions,
  useHookFocus,
  useCodePreview,
  useHookOpen,
  type HookDefinition,
} from '../services/hooks-store.ts';
import { hookParams, type HookParam } from './hook-params.ts';
import {
  ARGUMENT_MODES,
  modeForType,
  plainType,
  readArgument,
  writeArgument,
  type ArgumentMode,
} from './argument-value.ts';
import { KindMark, KIND_TEXT, type Kind } from './kinds.tsx';
import { hookOrderProblems } from './problems.ts';
import { layerLinks } from './layer-links.ts';
import { textPropOf } from './text-edit.ts';

// Loaded only when an effect body is opened.
const CodeEditor = lazy(() => import('./CodeEditor.tsx'));

const SECTION_TITLE = 'text-2xs font-medium text-fg-muted';

/** Pointer in the upper half of a row drops before it, in the lower half after it. */
const halfOf = (event: DragEvent<HTMLElement>): 'before' | 'after' => {
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
};

/**
 * The logic of one screen: its hooks in the order they run. Each row says what the hook gives
 * (a value or an effect) and opens an editor with its generated code, arguments, what it runs
 * with, its effect code and how a prop reads its result. Rows are reordered by dragging.
 */
export function LogicPanel({
  document,
  screen,
  editable,
  onRun,
  onSelectNode,
}: {
  document: RnjbDocument;
  screen: Screen | undefined;
  editable: boolean;
  onRun: (command: Command) => void;
  /** Selects a node of the screen, from the list of where a hook result is used. */
  onSelectNode?: (nodeId: string) => void;
}) {
  const i18n = useT();
  const definitions = useHookDefinitions();
  const libraries = [...new Set(definitions.map((definition) => definition.library))];
  const [choice, setChoice] = useState('');
  const open = useHookOpen((state) => state.open);
  const showCode = useCodePreview((state) => state.show);
  const toggle = useHookOpen((state) => state.toggle);
  const show = useHookOpen((state) => state.show);
  const [drag, setDrag] = useState<{
    id: string;
    over?: { id: string; half: 'before' | 'after' };
  }>();
  const focus = useHookFocus((state) => state.focus);
  const focused = useHookFocus((state) => state.id);
  // A hook just added, or picked in Layers, opens.
  useEffect(() => {
    if (focused) show(focused);
  }, [focused, show]);
  if (!screen) {
    return (
      <EmptyState title={i18n.t('editor.logic.noScreenTitle')}>
        {i18n.t('editor.logic.noScreenBody')}
      </EmptyState>
    );
  }
  const { hooks } = screen.logic;
  const variables = hookVariables(screen);
  const late = new Set(
    hookOrderProblems({ ...document, screens: [screen] }).map((problem) =>
      problem.id.replace(/^hook-order-/, ''),
    ),
  );
  const chosen = definitions.find(
    (definition) => `${definition.library}|${definition.name}` === choice,
  );
  const links = layerLinks(document, screen);
  const usedIn = (hook: HookUsage) =>
    [...links].flatMap(([nodeId, list]) => {
      const node = screen.nodes[nodeId];
      if (!node || nodeId === screen.rootId) return [];
      if (!list.some((link) => link.kind === 'hook' && link.hook === hook.hook)) return [];
      const text = textPropOf(node, document.strings)?.text;
      const name =
        node.kind === 'component' ? (node.name ?? node.ref.component) : (node.name ?? '');
      return [{ id: nodeId, label: text ? `${name} · ${text}` : name }];
    });
  const definitionOf = (hook: HookUsage) =>
    definitions.find(
      (candidate) => candidate.name === hook.hook && candidate.library === hook.library,
    );
  const effectOf = (hook: HookUsage) =>
    isEffectUsage(hook) || definitionOf(hook)?.isEffect === true;
  const component = document.components?.find((candidate) => candidate.id === screen.id);
  // Where a hook can go: the screens that use this component, or the components this screen uses.
  const moveTargets = (
    component
      ? [...new Set(instancesOf(document, component.id).map((use) => use.screenId))].map((id) =>
          document.screens.find((candidate) => candidate.id === id),
        )
      : [
          ...new Set(
            Object.values(screen.nodes).flatMap((node) =>
              node.kind === 'component' && node.instanceOf ? [node.instanceOf] : [],
            ),
          ),
        ].map((id) => document.components?.find((candidate) => candidate.id === id))
  ).flatMap((target) => (target ? [{ id: target.id, name: target.name }] : []));
  const add = () => {
    if (!chosen) return;
    onRun(addHookTo(document, screen.id, chosen, focus));
    setChoice('');
  };
  const drop = (targetId: string, half: 'before' | 'after') => {
    if (!drag || drag.id === targetId) return setDrag(undefined);
    const from = hooks.findIndex((hook) => hook.id === drag.id);
    let to = hooks.findIndex((hook) => hook.id === targetId) + (half === 'after' ? 1 : 0);
    if (from < to) to -= 1;
    onRun(moveHookTo(screen.id, drag.id, to));
    setDrag(undefined);
  };

  return (
    <div className="flex flex-col gap-3 px-3 pb-3">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <p className="min-w-0 truncate text-2xs text-fg-subtle">
            {component
              ? i18n.t('editor.logic.forComponent', { name: screen.name })
              : i18n.t('editor.logic.forScreen', { screen: screen.name })}
          </p>
          <Button size="sm" variant="ghost" onClick={() => showCode()}>
            <FileCode2 size={13} aria-hidden />
            {i18n.t('editor.code.open')}
          </Button>
        </div>
        {definitions.length === 0 ? (
          <p className="text-xs text-fg-muted">{i18n.t('editor.logic.noPacks')}</p>
        ) : (
          <div className="flex items-center gap-1.5">
            <Select
              aria-label={i18n.t('editor.logic.pick')}
              disabled={!editable}
              value={choice}
              onChange={(event) => setChoice(event.target.value)}
            >
              <option value="">{i18n.t('editor.logic.pickPlaceholder')}</option>
              {libraries.map((library) => (
                <optgroup key={library} label={library}>
                  {definitions
                    .filter((definition) => definition.library === library)
                    .map((definition) => (
                      <option
                        key={`${definition.library}|${definition.name}`}
                        value={`${definition.library}|${definition.name}`}
                      >
                        {definition.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </Select>
            <Button size="sm" variant="secondary" disabled={!editable || !chosen} onClick={add}>
              <Plus size={13} aria-hidden />
              {i18n.t('editor.logic.add')}
            </Button>
          </div>
        )}
      </div>

      {hooks.length === 0 ? (
        <p className="rounded-md bg-canvas px-3 py-4 text-center text-xs text-fg-muted">
          {i18n.t('editor.logic.empty')}
        </p>
      ) : (
        <HookRail
          hooks={hooks}
          kinds={hooks.map((hook) => (effectOf(hook) ? 'effect' : 'value'))}
          label={i18n.t('editor.logic.graph', { screen: screen.name })}
        >
          <ol className="flex flex-col">
            {hooks.map((hook, index) => {
              const definition = definitionOf(hook);
              const over = drag?.over?.id === hook.id ? drag.over.half : undefined;
              return (
                <li
                  key={hook.id}
                  onDragOver={(event) => {
                    if (!drag) return;
                    event.preventDefault();
                    const half = halfOf(event);
                    if (drag.over?.id !== hook.id || drag.over.half !== half)
                      setDrag({ id: drag.id, over: { id: hook.id, half } });
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    drop(hook.id, halfOf(event));
                  }}
                  className={cx(
                    'relative',
                    over === 'before' &&
                      'before:absolute before:top-0 before:right-0 before:left-7 before:z-10 before:h-0.5 before:rounded-full before:bg-(--selection-color)',
                    over === 'after' &&
                      'after:absolute after:right-0 after:bottom-0 after:left-7 after:z-10 after:h-0.5 after:rounded-full after:bg-(--selection-color)',
                  )}
                >
                  <HookItem
                    screen={screen}
                    hook={hook}
                    variable={variables.get(hook.id)}
                    variables={variables}
                    usedIn={usedIn(hook)}
                    onSelectNode={onSelectNode}
                    earlier={hooks
                      .slice(0, index)
                      .map((other) => variables.get(other.id))
                      .filter((name) => name !== undefined)}
                    definition={definition}
                    late={late.has(hook.id)}
                    open={open.has(hook.id)}
                    dragging={drag?.id === hook.id}
                    disabled={!editable}
                    onToggle={() => toggle(hook.id)}
                    onDragStart={() => setDrag({ id: hook.id })}
                    onDragEnd={() => setDrag(undefined)}
                    onRun={onRun}
                    moveTargets={moveTargets}
                  />
                </li>
              );
            })}
          </ol>
        </HookRail>
      )}
    </div>
  );
}

const RAIL_X = 14;

/**
 * The execution rail: one line through the hooks in the order they run, and a bridge from each
 * hook to every hook it depends on, drawn on the left so it never crosses the names. Stops are
 * measured where they landed, so open editors and reordering keep the drawing true.
 */
function HookRail({
  hooks,
  kinds,
  label,
  children,
}: {
  hooks: readonly HookUsage[];
  kinds: readonly Kind[];
  label: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [stops, setStops] = useState<number[]>([]);
  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return;
    const measure = () => {
      const top = container.getBoundingClientRect().top;
      const next = [...container.querySelectorAll<HTMLElement>('[data-stop]')].map((stop) => {
        const rect = stop.getBoundingClientRect();
        return Math.round(rect.top - top + rect.height / 2);
      });
      setStops((current) =>
        current.length === next.length && current.every((y, at) => y === next[at]) ? current : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [hooks]);
  const ids = hooks.map((hook) => hook.id);
  const bridges = hooks.flatMap((hook, to) =>
    hook.dependencies
      .map((id) => ids.indexOf(id))
      .filter((from) => from >= 0 && stops[from] !== undefined && stops[to] !== undefined)
      .map((from) => ({ from, to, key: `${ids[from]}-${hook.id}` })),
  );
  const first = stops[0];
  const last = stops.at(-1);
  return (
    <div ref={ref} className="relative">
      <svg
        {...(bridges.length > 0 ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
        className="pointer-events-none absolute top-0 left-0 h-full w-7 overflow-visible"
      >
        {first !== undefined && last !== undefined && last > first && (
          <line
            x1={RAIL_X}
            x2={RAIL_X}
            y1={first}
            y2={last}
            style={{ stroke: 'var(--line)' }}
            strokeWidth={2}
            strokeLinecap="round"
          />
        )}
        {bridges.map(({ from, to, key }) => {
          // Farther dependencies arc wider, so nested bridges never overlap.
          const bulge = RAIL_X - 4 - Math.min(to - from, 3) * 3;
          const y1 = stops[from] as number;
          const y2 = stops[to] as number;
          return (
            <path
              key={key}
              d={`M${RAIL_X} ${y1} C${bulge} ${y1} ${bulge} ${y2} ${RAIL_X} ${y2}`}
              fill="none"
              stroke="currentColor"
              strokeWidth={1.25}
              strokeOpacity={0.8}
              className={KIND_TEXT[kinds[to] ?? 'value']}
            />
          );
        })}
      </svg>
      {children}
    </div>
  );
}

/** The line the exporter writes for this hook in the screen. */
function generatedLine(hook: HookUsage, variable: string | undefined, screen: Screen): string {
  if (isEffectUsage(hook)) {
    const variables = hookVariables(screen);
    const deps = hook.dependencies
      .map((id) => variables.get(id))
      .filter((name) => name !== undefined);
    return `${hook.hook}(() => {${hook.body ? ' … ' : ''}}, [${deps.join(', ')}]);`;
  }
  return hookDeclaration(hook, variable ?? 'result');
}

/** Declared parameters a value has not been given yet (optional ones aside). */
const missingParams = (params: readonly HookParam[], hook: HookUsage) =>
  params.filter((param) => !param.optional && !hook.bindings[param.name]);

function HookItem({
  screen,
  hook,
  variable,
  variables,
  usedIn,
  onSelectNode,
  earlier,
  definition,
  late,
  open,
  dragging,
  disabled,
  onToggle,
  onDragStart,
  onDragEnd,
  onRun,
  moveTargets,
}: {
  screen: Screen;
  hook: HookUsage;
  variable: string | undefined;
  variables: ReadonlyMap<string, string>;
  /** Nodes whose props read this hook's result. */
  usedIn: readonly { id: string; label: string }[];
  onSelectNode?: ((nodeId: string) => void) | undefined;
  /** Results of the hooks above: the only ones an argument can read. */
  earlier: readonly string[];
  definition: HookDefinition | undefined;
  /** An argument reads a result that does not exist yet. */
  late: boolean;
  open: boolean;
  dragging: boolean;
  disabled: boolean;
  onToggle: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onRun: (command: Command) => void;
  /** Owners this hook can move to; none hides «Mover a…». */
  moveTargets: readonly { id: string; name: string }[];
}) {
  const i18n = useT();
  const [editing, setEditing] = useState<string>();
  const [newBinding, setNewBinding] = useState({ name: '', value: '' });
  const focused = useHookFocus((state) => state.id === hook.id);
  const clearFocus = useHookFocus((state) => state.clear);
  const showCode = useCodePreview((state) => state.show);
  const itemRef = useRef<HTMLDivElement>(null);
  // Just added (here, from Hooks or from the board) or picked in Layers: bring it into view.
  useEffect(() => {
    if (!focused) return;
    itemRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const timer = setTimeout(clearFocus, 1800);
    return () => clearTimeout(timer);
  }, [focused, clearFocus]);
  const effect = isEffectUsage(hook) || definition?.isEffect === true;
  const others = screen.logic.hooks.filter((other) => other.id !== hook.id);
  // An effect's callback is its body; every other parameter is an argument to fill in.
  const params = definition && !effect ? hookParams(definition.signature) : [];
  const known = new Set(params.map((param) => param.name));
  const bindings = Object.entries(hook.bindings).filter(([name]) => !known.has(name));
  const missing = missingParams(params, hook);
  const update = (patch: Parameters<typeof updateHook>[2]) =>
    onRun(updateHook(screen.id, hook.id, patch));
  /** Arguments are passed by position: the declared ones first, in order, then any extra. */
  const setArgument = (name: string, value: string) => {
    const values = params.map((param) =>
      param.name === name ? value.trim() : (hook.bindings[param.name] ?? ''),
    );
    let end = values.length;
    while (end > 0 && values[end - 1] === '') end -= 1;
    update({
      bindings: {
        ...Object.fromEntries(
          params.slice(0, end).map((param, at) => [param.name, values[at] || 'undefined']),
        ),
        ...Object.fromEntries(bindings),
      },
    });
  };
  const presentationAllowed = definition ? definition.allowedLayers.includes('presentation') : true;
  const warning = late
    ? i18n.t('editor.logic.lateWarning')
    : missing.length > 0
      ? i18n.t('editor.logic.missingArgs', { names: missing.map((param) => param.name).join(', ') })
      : undefined;

  // What it runs with, by the name the code uses (`count`), not by the hook.
  const deps = hook.dependencies
    .map((id) => variables.get(id) ?? screen.logic.hooks.find((other) => other.id === id)?.hook)
    .filter((name) => name !== undefined);
  const summary = effect
    ? deps.length > 0
      ? i18n.t('editor.logic.runsWith', { names: deps.join(', ') })
      : i18n.t('editor.logic.runsOnce')
    : undefined;

  return (
    <div
      ref={itemRef}
      role="group"
      aria-label={hook.hook}
      className={cx(
        'group/hook rounded-md transition-shadow duration-500',
        focused && 'shadow-[0_0_0_2px_var(--selection-color),0_0_0_5px_var(--selection-halo)]',
        dragging && 'opacity-40',
      )}
    >
      <div className="flex items-center">
        {/* The stop on the rail: masked by the panel so the line seems to pass behind it. */}
        <span data-stop className="flex h-10 w-7 shrink-0 items-center justify-center">
          <span className="relative z-10 rounded-full bg-panel p-[3px]">
            <KindMark kind={effect ? 'effect' : 'value'} size={10} />
          </span>
        </span>
        <div
          draggable={!disabled}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', hook.id);
            onDragStart();
          }}
          onDragEnd={onDragEnd}
          className={cx(
            'flex h-10 min-w-0 flex-1 items-center gap-1 rounded-md pr-0.5',
            open ? 'bg-hover' : 'hover:bg-hover',
          )}
        >
          <button
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            className="flex h-full min-w-0 flex-1 flex-col items-start justify-center gap-0.5 pl-1.5 text-left"
          >
            <span className="max-w-full truncate font-mono text-xs leading-none font-medium text-fg">
              {hook.hook}
            </span>
            {effect ? (
              <span className="max-w-full truncate text-2xs leading-none text-fg-subtle">
                {summary}
              </span>
            ) : (
              variable && (
                <span className="max-w-full truncate font-mono text-2xs leading-none text-kind-value">
                  {variable}
                </span>
              )
            )}
          </button>
          {warning && (
            <span title={warning} className="shrink-0 px-0.5 text-warning-fg">
              <CircleAlert size={13} aria-label={warning} />
            </span>
          )}
          <span
            title={i18n.t('editor.logic.dragToReorder')}
            className={cx(
              'flex h-6 w-4 shrink-0 items-center justify-center text-fg-subtle',
              disabled
                ? 'invisible'
                : 'cursor-grab opacity-0 group-hover/hook:opacity-100 active:cursor-grabbing',
            )}
          >
            <GripVertical size={12} aria-hidden />
          </span>
          {moveTargets.length > 0 && (
            <Menu>
              <MenuTrigger asChild>
                <IconButton
                  size="sm"
                  label={i18n.t('editor.logic.moveTo', { name: hook.hook })}
                  icon={<ArrowRightLeft size={13} />}
                  disabled={disabled}
                  className={cx(
                    'focus-visible:opacity-100 data-[state=open]:opacity-100',
                    !open && 'opacity-0 group-hover/hook:opacity-100',
                  )}
                />
              </MenuTrigger>
              <MenuContent align="end">
                {moveTargets.map((target) => (
                  <MenuItem
                    key={target.id}
                    // A refused move (RNJB-603) is reported by `onRun`.
                    onSelect={() => {
                      onRun(moveHookToOwner(screen.id, hook.id, target.id));
                      // `onRun` hides a refusal, so the toast repeats the rule (RNJB-603).
                      const tied =
                        hook.dependencies.length > 0 ||
                        screen.logic.hooks.some((other) => other.dependencies.includes(hook.id));
                      if (!tied)
                        toast.success(
                          i18n.t('editor.logic.moved', { name: hook.hook, owner: target.name }),
                        );
                    }}
                  >
                    {target.name}
                  </MenuItem>
                ))}
              </MenuContent>
            </Menu>
          )}
          <IconButton
            size="sm"
            label={i18n.t('editor.logic.remove', { name: hook.hook })}
            icon={<Trash2 size={13} />}
            disabled={disabled}
            className={cx(
              'focus-visible:opacity-100',
              !open && 'opacity-0 group-hover/hook:opacity-100',
            )}
            onClick={() => onRun(removeHook(screen.id, hook.id))}
          />
        </div>
      </div>

      {open && (
        <div className="ml-7 flex flex-col gap-4 pt-2 pr-1 pb-4 pl-1.5">
          {(definition?.description || warning || (definition && !presentationAllowed)) && (
            <div className="flex flex-col gap-1">
              {definition?.description && (
                <p className="text-xs text-fg-muted">{definition.description}</p>
              )}
              {warning && <p className="text-2xs text-warning-fg">{warning}</p>}
              {definition && !presentationAllowed && (
                <Badge tone="danger">{definition.allowedLayers.join(' · ')}</Badge>
              )}
            </div>
          )}

          {effect ? (
            <>
              <Step number={1} title={i18n.t('editor.logic.effectWhat')}>
                {editing === undefined ? (
                  <>
                    {hook.body ? (
                      <pre className="max-h-28 overflow-auto rounded-sm bg-canvas px-2 py-1.5 font-mono text-2xs text-fg">
                        {hook.body.source}
                      </pre>
                    ) : (
                      <p className="text-2xs text-fg-subtle">
                        {i18n.t('editor.logic.effectEmpty')}
                      </p>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      className="self-start"
                      disabled={disabled}
                      onClick={() => setEditing(hook.body?.source ?? '')}
                    >
                      <Code2 size={13} aria-hidden />
                      {hook.body ? i18n.t('editor.logic.editBody') : i18n.t('editor.logic.addBody')}
                    </Button>
                  </>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    <Suspense
                      fallback={
                        <span className="flex items-center gap-2 text-xs text-fg-muted">
                          <Spinner size={12} />
                          {i18n.t('editor.logic.loadingEditor')}
                        </span>
                      }
                    >
                      <CodeEditor
                        label={i18n.t('editor.logic.body', { name: hook.hook })}
                        value={editing}
                        readOnly={disabled}
                        onChange={setEditing}
                      />
                    </Suspense>
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(undefined)}>
                        {i18n.t('common.cancel')}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={disabled}
                        onClick={() => {
                          onRun(setHookBody(screen.id, hook.id, { source: editing }));
                          setEditing(undefined);
                        }}
                      >
                        {i18n.t('editor.logic.saveBody')}
                      </Button>
                    </div>
                  </div>
                )}
              </Step>
              <Step number={2} title={i18n.t('editor.logic.effectWhen')}>
                <p className="text-2xs text-fg-muted">
                  {hook.dependencies.length === 0
                    ? i18n.t('editor.logic.onOpen')
                    : i18n.t('editor.logic.whenChanges')}
                </p>
                {others.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {others.map((other) => {
                      const on = hook.dependencies.includes(other.id);
                      const name = variables.get(other.id) ?? other.hook;
                      return (
                        <button
                          key={other.id}
                          type="button"
                          role="switch"
                          aria-checked={on}
                          aria-label={i18n.t('editor.logic.dependsOn', {
                            name: hook.hook,
                            other: other.hook,
                          })}
                          disabled={disabled}
                          onClick={() =>
                            update({
                              dependencies: on
                                ? hook.dependencies.filter((id) => id !== other.id)
                                : [...hook.dependencies, other.id],
                            })
                          }
                          className={cx(
                            'inline-flex h-6 items-center gap-1.5 rounded-full px-2 font-mono text-2xs',
                            on
                              ? 'bg-accent-subtle text-accent-fg shadow-[inset_0_0_0_1px_var(--accent-line)]'
                              : 'text-fg-muted shadow-[inset_0_0_0_1px_var(--line-subtle)] hover:text-fg',
                          )}
                        >
                          <KindMark kind={isEffectUsage(other) ? 'effect' : 'value'} size={7} />
                          {name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </Step>
            </>
          ) : (
            <>
              <Step
                number={1}
                title={i18n.t('editor.logic.resultName')}
                hint={i18n.t('editor.logic.resultNameHint')}
              >
                <CommitInput
                  mono
                  label={i18n.t('editor.logic.resultNameOf', { name: hook.hook })}
                  placeholder={variable}
                  value={hook.name ?? ''}
                  disabled={disabled}
                  onCommit={(name) => update({ name })}
                />
                {variable && isStateHook(hook) && (
                  <p className="text-2xs text-fg-subtle">
                    {i18n.t('editor.logic.stateHint', {
                      value: variable,
                      setter: setterOf(variable),
                    })}
                  </p>
                )}
              </Step>
              <Step number={2} title={i18n.t('editor.logic.configure')}>
                {params.length === 0 ? (
                  <p className="text-2xs text-fg-subtle">{i18n.t('editor.logic.noArgs')}</p>
                ) : (
                  params.map((param) => (
                    <ArgumentField
                      key={`${param.name}|${hook.bindings[param.name] ?? ''}`}
                      param={param}
                      help={definition?.params?.[param.name]}
                      hook={hook.hook}
                      value={hook.bindings[param.name]}
                      variables={[...earlier, 'routeParams', 'uiState']}
                      disabled={disabled}
                      onChange={(code) => setArgument(param.name, code)}
                    />
                  ))
                )}
              </Step>
              <Step number={3} title={i18n.t('editor.logic.useIt')}>
                {usedIn.length > 0 ? (
                  <ul className="flex flex-col">
                    {usedIn.map((node) => (
                      <li key={node.id}>
                        <button
                          type="button"
                          onClick={() => onSelectNode?.(node.id)}
                          className="flex h-6 w-full items-center gap-1.5 rounded-sm px-1 text-left text-xs hover:bg-hover"
                        >
                          <KindMark kind="value" size={7} />
                          <span className="truncate">{node.label}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-2xs text-fg-muted">
                    {i18n.t('editor.logic.notUsed', { variable: variable ?? hook.hook })}
                  </p>
                )}
              </Step>
            </>
          )}

          <div className="flex flex-col gap-1">
            <span className={SECTION_TITLE}>{i18n.t('editor.logic.preview')}</span>
            <code
              aria-label={i18n.t('editor.logic.generated')}
              title={definition?.signature}
              className="block rounded-sm bg-canvas px-2 py-1.5 font-mono text-2xs break-all whitespace-pre-wrap text-fg"
            >
              {generatedLine(hook, variable, screen)}
            </code>
            <button
              type="button"
              aria-label={i18n.t('editor.code.openHook', { name: variable ?? hook.hook })}
              onClick={() => showCode(hook.id)}
              className="inline-flex items-center gap-1 self-end text-2xs text-accent-fg hover:underline"
            >
              <FileCode2 size={12} aria-hidden />
              {i18n.t('editor.code.where')}
            </button>
          </div>

          <details className="group">
            <summary className="cursor-pointer text-2xs text-fg-subtle select-none hover:text-fg">
              {i18n.t('editor.logic.advanced')}
            </summary>
            <div className="flex flex-col gap-2 pt-2">
              {!effect && others.length > 0 && (
                <fieldset className="flex flex-col gap-1">
                  <legend className="mb-1 text-2xs font-medium text-fg-muted">
                    {i18n.t('editor.logic.dependencies')}
                  </legend>
                  {others.map((other) => (
                    <span
                      key={other.id}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="truncate font-mono">{other.hook}</span>
                      <Switch
                        label={i18n.t('editor.logic.dependsOn', {
                          name: hook.hook,
                          other: other.hook,
                        })}
                        checked={hook.dependencies.includes(other.id)}
                        onCheckedChange={(on) =>
                          update({
                            dependencies: on
                              ? [...hook.dependencies, other.id]
                              : hook.dependencies.filter((id) => id !== other.id),
                          })
                        }
                      />
                    </span>
                  ))}
                </fieldset>
              )}
              <label className="flex items-center gap-1.5">
                <span
                  className="max-w-1/2 shrink-0 truncate font-mono text-2xs text-fg-subtle"
                  title={hook.library}
                >
                  {hook.library}@
                </span>
                <CommitInput
                  mono
                  label={i18n.t('editor.logic.version', { name: hook.hook })}
                  value={hook.version}
                  disabled={disabled}
                  onCommit={(version) => update({ version })}
                />
              </label>
              {(!definition || bindings.length > 0) && (
                <div className="flex flex-col gap-1">
                  <span className="text-2xs font-medium text-fg-muted">
                    {i18n.t('editor.logic.bindings')}
                  </span>
                  {bindings.map(([name, value]) => (
                    <div key={name} className="flex items-center gap-1.5">
                      <span className="w-20 shrink-0 truncate font-mono text-2xs" title={name}>
                        {name}
                      </span>
                      <CommitInput
                        mono
                        label={i18n.t('editor.logic.bindingValue', { name })}
                        value={value}
                        disabled={disabled}
                        onCommit={(next) =>
                          update({ bindings: { ...hook.bindings, [name]: next } })
                        }
                      />
                      <IconButton
                        size="sm"
                        label={i18n.t('editor.logic.removeBinding', { name })}
                        icon={<Trash2 size={12} />}
                        disabled={disabled}
                        onClick={() => {
                          const { [name]: _removed, ...rest } = hook.bindings;
                          update({ bindings: rest });
                        }}
                      />
                    </div>
                  ))}
                  <div className="flex items-center gap-1.5">
                    <Input
                      size="sm"
                      mono
                      className="w-20 shrink-0"
                      aria-label={i18n.t('editor.logic.bindingName', { name: hook.hook })}
                      placeholder={i18n.t('editor.logic.bindingNamePlaceholder')}
                      disabled={disabled}
                      spellCheck={false}
                      value={newBinding.name}
                      onChange={(event) =>
                        setNewBinding((state) => ({ ...state, name: event.target.value }))
                      }
                    />
                    <Input
                      size="sm"
                      mono
                      aria-label={i18n.t('editor.logic.bindingNewValue', { name: hook.hook })}
                      placeholder={i18n.t('editor.logic.bindingValuePlaceholder')}
                      disabled={disabled}
                      spellCheck={false}
                      value={newBinding.value}
                      onChange={(event) =>
                        setNewBinding((state) => ({ ...state, value: event.target.value }))
                      }
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={disabled || !newBinding.name.trim() || !newBinding.value.trim()}
                      onClick={() => {
                        update({
                          bindings: {
                            ...hook.bindings,
                            [newBinding.name.trim()]: newBinding.value.trim(),
                          },
                        });
                        setNewBinding({ name: '', value: '' });
                      }}
                    >
                      <Plus size={13} aria-hidden />
                      {i18n.t('editor.logic.addBinding')}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </details>
        </div>
      )}
    </div>
  );
}

/** One step of building a hook; steps follow the order they are filled in. */
function Step({
  number,
  title,
  hint,
  children,
}: {
  number: number;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <h4 className="flex items-baseline gap-1.5 text-xs font-medium text-fg">
        <span className="tabular text-2xs text-fg-subtle">{number}</span>
        {title}
      </h4>
      {hint && <p className="-mt-1 text-2xs text-fg-subtle">{hint}</p>}
      {children}
    </section>
  );
}

/**
 * One argument: its kind (text, number, yes/no, a variable, or code) picks the control, and the
 * editor writes valid code for it, quotes included.
 */
function ArgumentField({
  param,
  help,
  hook,
  value,
  variables,
  disabled,
  onChange,
}: {
  param: HookParam;
  /** What the parameter is for, in plain words, when the catalog says. */
  help: string | undefined;
  hook: string;
  value: string | undefined;
  variables: readonly string[];
  disabled: boolean;
  onChange: (code: string) => void;
}) {
  const i18n = useT();
  const stored = readArgument(value, variables, modeForType(param.type));
  const [mode, setMode] = useState(stored.mode);
  const label = i18n.t('editor.logic.argument', { name: param.name, hook });
  const pick = (next: ArgumentMode) => {
    setMode(next);
    // A yes/no and a variable are complete as soon as they are picked.
    if (next === 'boolean')
      onChange(writeArgument('boolean', stored.value === 'true' ? 'true' : 'false'));
    else if (next === 'variable' && variables[0]) onChange(variables[0]);
    else if (stored.value !== '') onChange(writeArgument(next, stored.value));
  };
  return (
    <div className="flex flex-col gap-1">
      <span className="flex flex-col gap-0.5" title={param.type}>
        <span className="flex items-baseline gap-1.5">
          <span className="font-mono text-2xs font-medium text-fg">{param.name}</span>
          <span className="min-w-0 text-2xs text-fg-subtle">
            {[
              plainType(param.type)
                .map((plain) =>
                  'key' in plain ? i18n.t(`editor.logic.typeWords.${plain.key}`) : plain.name,
                )
                .join(i18n.t('editor.logic.typeOr')),
              param.optional ? i18n.t('editor.logic.optional') : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        {help && <span className="text-2xs text-fg-muted">{help}</span>}
      </span>
      <div className="flex items-center gap-1.5">
        <Select
          aria-label={i18n.t('editor.logic.argumentKind', { name: param.name })}
          className="w-24 shrink-0"
          disabled={disabled}
          value={mode}
          onChange={(event) => pick(event.target.value as ArgumentMode)}
        >
          {ARGUMENT_MODES.map((option) => (
            <option key={option} value={option}>
              {i18n.t(`editor.logic.mode.${option}`)}
            </option>
          ))}
        </Select>
        {mode === 'boolean' ? (
          <Switch
            label={label}
            checked={stored.value === 'true'}
            onCheckedChange={(on) => onChange(on ? 'true' : 'false')}
          />
        ) : mode === 'variable' ? (
          <Select
            aria-label={label}
            disabled={disabled}
            value={stored.mode === 'variable' ? stored.value : ''}
            onChange={(event) => onChange(event.target.value)}
          >
            <option value="">{i18n.t('editor.logic.chooseVariable')}</option>
            {variables.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        ) : (
          <CommitInput
            mono={mode !== 'text'}
            label={label}
            placeholder={i18n.t(`editor.logic.placeholder.${mode}`)}
            value={stored.mode === mode ? stored.value : ''}
            disabled={disabled}
            onCommit={(next) => onChange(next.trim() === '' ? '' : writeArgument(mode, next))}
          />
        )}
      </div>
    </div>
  );
}
