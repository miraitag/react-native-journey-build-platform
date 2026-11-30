import {
  escapeRegExp,
  hookDeclaration,
  hookArguments,
  hookNames,
  readsName,
  hookVariables,
  instancesOf,
  isEffectUsage,
  CONTENT_STYLE_KEYS,
  isScrollView,
  deriveNames,
  toCamelCase,
  toPascalCase,
  type CodeBlock,
  type ComponentNode,
  type DocumentNode,
  type FormField,
  type JourneyComponent,
  type PropValue,
  type RnjbDocument,
  type Screen,
  type Spacing,
  type SpacingValue,
} from '@rnjb/core';
import { posix } from 'node:path';
import type { ComponentManifest, LibraryPack, ProfilePack, TeamConfig } from '@rnjb/pack-schema';
import type { Files } from './plan.ts';

/**
 * `emit` half of the codecs (§16, ADR 0003). The default profile follows the team skills
 * (architecture and code quality), which are the normative source of its conventions (§22).
 */

export interface MissingCodec {
  kind: 'component' | 'hook' | 'form' | 'handler';
  screen: string;
  name: string;
}

export interface EmitResult {
  files: Files;
  /** Nodes or hooks nothing can emit; the export must stop and list them (§16.1). */
  missing: MissingCodec[];
  /** Where each screen's code goes, by screen id: what the editor shows to say where a hook is. */
  screenFiles: Record<string, { screen: string; viewModel: string; uiState: string }>;
  /** Where each used journey component's code goes, by component id. */
  componentFiles: Record<string, { component: string; props: string }>;
}

/** Libraries the skills require as runtime `dependencies` when a form uses them (forms rule). */
const FORM_RUNTIME = ['@hookform/resolvers', 'react-hook-form', 'yup'];

const slugOf = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'screen';

const q = (text: string): string =>
  `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'").replaceAll('\n', '\\n')}'`;

/** JSX attributes cannot escape quotes, so awkward text goes in an expression. */
const attrString = (name: string, text: string): string =>
  /["\\\n]/.test(text) ? `${name}={${q(text)}}` : `${name}="${text}"`;
const isIdentifier = (text: string): boolean => /^[A-Za-z_$][\w$]*$/.test(text);
const keyOf = (key: string): string => (isIdentifier(key) ? key : q(key));
/** One property access: `root.key`, or `root['a.b']` when the key is not an identifier. */
const member = (root: string, key: string): string =>
  isIdentifier(key) ? `${root}.${key}` : `${root}[${q(key)}]`;
const access = (root: string, path: string): string =>
  path.split('.').filter(Boolean).reduce(member, root);
const byName = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

/** Names of each screen, made unique when two screens slug to the same text. */
function screenSlugs(screens: readonly Screen[]): Map<string, string> {
  const used = new Set<string>();
  const result = new Map<string, string>();
  for (const screen of screens) {
    let slug = slugOf(screen.name);
    for (let n = 2; used.has(slug); n += 1) slug = `${slugOf(screen.name)}-${n}`;
    used.add(slug);
    result.set(screen.id, slug);
  }
  return result;
}

/** Module specifier from one generated file to another, both relative to the project root. */
export function importPath(fromFile: string, toFile: string): string {
  const relative = posix.relative(posix.dirname(fromFile), toFile.replace(/\.tsx?$/, ''));
  return relative.startsWith('.') ? relative : `./${relative}`;
}

/** What every generated module needs to know about the project layout. */
interface Layout {
  values: string;
  /** Text keys that cannot nest (`a` and `a.b` both exist): they stay flat in `strings`. */
  flatStrings: ReadonlySet<string>;
  /** The exported journey components by id: what an instance imports and which props it takes. */
  components: ReadonlyMap<string, { name: string; file: string; props: ReadonlySet<string> }>;
}

/** The paths a screen's files live at, from the profile's folders and suffixes. */
interface ScreenPaths {
  screen: string;
  viewModel: string;
  uiState: string;
  schema: string;
  formModel: string;
  schemaHelper: string;
  navigator: string;
}

class Imports {
  private readonly named = new Map<string, Set<string>>();
  private readonly types = new Map<string, Set<string>>();
  private readonly lines = new Set<string>();

  /** `file` is where the imports are written. */
  constructor(
    private readonly file: string,
    private readonly layout: Layout,
  ) {}

  /** Imports `name` from another generated file, given by its path in the project. */
  local(toFile: string, name: string, typeOnly = false): void {
    (typeOnly ? this.addType : this.add).call(this, importPath(this.file, toFile), name);
  }

  /** The expression for a document text, importing `strings`. */
  string(key: string): string {
    this.local(`${this.layout.values}/strings.ts`, 'strings');
    return this.layout.flatStrings.has(key) ? member('strings', key) : access('strings', key);
  }

  /** The exported component an instance points to, imported; `undefined` when it is not exported. */
  component(id: string): { name: string; props: ReadonlySet<string> } | undefined {
    const found = this.layout.components.get(id);
    if (found) this.local(found.file, found.name);
    return found;
  }

  tokens(): void {
    this.local(`${this.layout.values}/tokens.ts`, 'tokens');
  }

  regex(): void {
    this.local(`${this.layout.values}/regex.ts`, 'regex');
  }

  add(from: string, name: string): void {
    const set = this.named.get(from) ?? new Set<string>();
    set.add(name);
    this.named.set(from, set);
  }

  addType(from: string, name: string): void {
    const set = this.types.get(from) ?? new Set<string>();
    set.add(name);
    this.types.set(from, set);
  }

  raw(line: string): void {
    this.lines.add(line);
  }

  render(): string {
    const out: string[] = [];
    const sorted = (map: Map<string, Set<string>>) =>
      [...map].sort(([a], [b]) => a.localeCompare(b));
    for (const [from, names] of sorted(this.named))
      out.push(`import { ${[...names].sort(byName).join(', ')} } from ${q(from)};`);
    for (const [from, names] of sorted(this.types))
      out.push(`import type { ${[...names].sort(byName).join(', ')} } from ${q(from)};`);
    out.push(...[...this.lines].sort());
    return out.length > 0 ? `${out.join('\n')}\n\n` : '';
  }
}

// ---------------------------------------------------------------------------
// JSX and styles
// ---------------------------------------------------------------------------

/** `group` may itself be a path (`typography.heading`); names need not be identifiers. */
const tokenRef = (group: string, name: string): string =>
  `${access('tokens', group)}${isIdentifier(name) ? `.${name}` : `[${q(name)}]`}`;

function spacingValue(value: SpacingValue): string {
  return value.type === 'literal' ? String(value.value) : tokenRef(value.group, value.name);
}

/** The property an entry of `styleOf` sets: `alignItems` of `alignItems: 'center'`. */
const styleKey = (entry: string) => entry.slice(0, entry.indexOf(':'));

/** Style entries of a node, or none; tokens are imported when used. */
function styleOf(node: ComponentNode, imports: Imports): string[] {
  const entries: string[] = [];
  const { layout, spacing } = node;
  for (const [key, value] of Object.entries(layout)) {
    if (value !== undefined)
      entries.push(`${key}: ${typeof value === 'number' ? value : q(value)}`);
  }
  const sides = ['top', 'right', 'bottom', 'left'] as const;
  for (const kind of ['margin', 'padding'] as const) {
    const group: Spacing[typeof kind] = spacing[kind];
    for (const side of sides) {
      const value = group?.[side];
      if (value)
        entries.push(`${kind}${side[0]?.toUpperCase()}${side.slice(1)}: ${spacingValue(value)}`);
    }
  }
  if (spacing.gap) entries.push(`gap: ${spacingValue(spacing.gap)}`);
  if (entries.some((entry) => entry.includes('tokens.'))) imports.tokens();
  return entries;
}

const BINDING_ROOTS = {
  uiState: 'uiState',
  form: 'form',
  param: 'routeParams',
} as const;

/**
 * JSX content for a text `children`, or `undefined` to keep it as an attribute. Plain text only
 * when JSX would read it back unchanged (no braces, tags, entities, line breaks or edge spaces);
 * otherwise a string expression.
 */
function childContent(value: PropValue, imports: Imports): string | undefined {
  if (value.type === 'string') return `{${imports.string(value.key)}}`;
  if (value.type === 'expression') return `{${value.code}}`;
  if (value.type === 'binding' && value.source === 'prop') return `{${value.path}}`;
  if (value.type !== 'literal' || typeof value.value !== 'string') return undefined;
  const text = value.value;
  return /^[^\s{}<>&]([^{}<>&\n]*[^\s{}<>&])?$/.test(text) && !/\s{2}/.test(text)
    ? text
    : `{${q(text)}}`;
}

function propOf(name: string, value: PropValue, imports: Imports): string {
  switch (value.type) {
    case 'literal':
      return typeof value.value === 'string'
        ? attrString(name, value.value)
        : `${name}={${JSON.stringify(value.value)}}`;
    case 'string':
      return `${name}={${imports.string(value.key)}}`;
    case 'token':
      imports.tokens();
      return `${name}={${tokenRef(value.group, value.name)}}`;
    case 'icon':
      return attrString(name, value.name);
    case 'binding':
      // react-hook-form exposes a field's value through `watch`, not as a property of the form.
      if (value.source === 'form') return `${name}={form.watch(${q(value.path)})}`;
      // A handler is a local `goTo` of the screen or an action it reads from the view model.
      // A component prop is a parameter of the component function.
      return value.source === 'handler' || value.source === 'prop'
        ? `${name}={${value.path}}`
        : `${name}={${access(BINDING_ROOTS[value.source], value.path)}}`;
    case 'expression':
      return `${name}={${value.code}}`;
  }
}

/** Styles go to one `StyleSheet.create` per screen (no inline style objects). */
class StyleSheetEntries {
  readonly entries: { key: string; body: string[] }[] = [];
  private readonly used = new Set<string>();

  add(node: ComponentNode, body: string[], suffix = ''): string {
    const base = `${toCamelCase(slugOf(node.name ?? node.ref.component)) || 'node'}${suffix}`;
    let key = base;
    for (let n = 2; this.used.has(key); n += 1) key = `${base}${n}`;
    this.used.add(key);
    this.entries.push({ key, body });
    return key;
  }
}

/** A form field bound to a node, with the props its component takes the field through. */
interface BoundField {
  field: FormField;
  binding: ComponentManifest['formBinding'];
}

/**
 * Props that tie a control to its react-hook-form field. The names come from the component's
 * `formBinding` in its library pack; without one, React Native's `TextInput` and `Switch` names.
 */
function fieldProps({ field, binding }: BoundField): [string, string][] {
  const boolean = field.type === 'boolean';
  const value = binding?.value ?? 'value';
  const onChange = binding?.onChange ?? (boolean ? 'onValueChange' : 'onChangeText');
  // A binding that names only `error` keeps the default value props, `onBlur` included.
  const named = binding?.value !== undefined || binding?.onChange !== undefined;
  const onBlur = named ? binding?.onBlur : boolean ? undefined : 'onBlur';
  const number = field.type === 'number';
  return [
    ...(binding?.error
      ? [[binding.error, `${binding.error}={fieldState.error?.message}`] as [string, string]]
      : []),
    ...(onBlur ? [[onBlur, `${onBlur}={field.onBlur}`] as [string, string]] : []),
    [
      onChange,
      number
        ? `${onChange}={(text) => field.onChange(Number(text))}`
        : `${onChange}={field.onChange}`,
    ],
    [
      value,
      number
        ? `${value}={field.value === undefined ? '' : String(field.value)}`
        : `${value}={field.value}`,
    ],
  ];
}

function emitNode(
  screen: Screen,
  id: string,
  imports: Imports,
  styles: StyleSheetEntries,
  missing: MissingCodec[],
  depth: number,
  /** Form fields by the node they are bound to: the node is rendered through a `Controller`. */
  fields: ReadonlyMap<string, BoundField> = new Map(),
  bound?: BoundField,
): string {
  const node: DocumentNode | undefined = screen.nodes[id];
  const pad = '  '.repeat(depth);
  if (!node) return '';
  if (node.kind === 'code') {
    for (const line of node.code.imports) imports.raw(line);
    return `${pad}{${node.code.source.trim()}}`;
  }

  if (node.instanceOf !== undefined) {
    const target = imports.component(node.instanceOf);
    if (!target) {
      missing.push({ kind: 'component', screen: screen.name, name: node.name ?? node.id });
      return '';
    }
    const attrs = Object.entries(node.props)
      .filter(([name]) => target.props.has(name))
      .map(([name, value]): [string, string] => [name, propOf(name, value, imports)])
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, attr]) => attr);
    // The instance's own layout and spacing go to a wrapping View: a component takes no style.
    const style = styleOf(node, imports);
    if (style.length === 0) return `${pad}<${[target.name, ...attrs].join(' ')} />`;
    imports.add('react-native', 'View');
    return `${pad}<View style={styles.${styles.add(node, style)}}>\n${pad}  <${[target.name, ...attrs].join(' ')} />\n${pad}</View>`;
  }

  const { component, package: pkg } = node.ref;
  if (!component || !pkg) {
    missing.push({ kind: 'component', screen: screen.name, name: node.name ?? node.id });
    return '';
  }
  const field = fields.get(id);
  if (field && !bound) {
    imports.add('react-hook-form', 'Controller');
    const control = emitNode(screen, id, imports, styles, missing, depth + 2, fields, field);
    return `${pad}<Controller\n${pad}  control={form.control}\n${pad}  name=${q(field.field.name)}\n${pad}  render={({ ${field.binding?.error ? 'field, fieldState' : 'field'} }) => (\n${control}\n${pad}  )}\n${pad}/>`;
  }
  imports.add(pkg, component);
  // Children that fill a prop of this node (`icon`) are written in that prop, not as content.
  const slotted = new Map<string, string>();
  const inner: string[] = [];
  for (const child of node.children) {
    const found = screen.nodes[child];
    if (found?.kind === 'component' && found.slot) {
      const jsx = emitNode(screen, child, imports, styles, missing, depth + 2, fields);
      if (jsx) {
        const open = found.slot.component ? '{() => (' : '{';
        const close = found.slot.component ? ')}' : '}';
        slotted.set(found.slot.prop, `${found.slot.prop}=${open}\n${jsx}\n${pad}  ${close}`);
      }
    } else inner.push(child);
  }
  // A text `children` without child nodes is written as content: `<Text>Hola</Text>`.
  const { children: childrenProp, ...otherProps } = node.props;
  const content =
    inner.length === 0 && childrenProp ? childContent(childrenProp, imports) : undefined;
  const controlled = bound ? fieldProps(bound) : [];
  const attrs = [
    ...Object.entries(content === undefined ? node.props : otherProps)
      // A slot, or the form field it is bound to, wins over a value left in the same prop.
      .filter(([name]) => !slotted.has(name) && !controlled.some(([taken]) => taken === name))
      .map(([name, value]): [string, string] => [name, propOf(name, value, imports)]),
    ...slotted,
    ...controlled,
  ]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, text]) => text);
  const style = styleOf(node, imports);
  // A ScrollView lays its children out in its content: that part goes to `contentContainerStyle`.
  const scroll = isScrollView(node.ref);
  const own = scroll ? style.filter((entry) => !CONTENT_STYLE_KEYS.has(styleKey(entry))) : style;
  const inside = scroll ? style.filter((entry) => CONTENT_STYLE_KEYS.has(styleKey(entry))) : [];
  if (inside.length > 0)
    attrs.push(`contentContainerStyle={styles.${styles.add(node, inside, 'Content')}}`);
  if (own.length > 0) attrs.push(`style={styles.${styles.add(node, own)}}`);
  const open = [component, ...attrs].join(' ');
  const children = inner
    .map((child) => emitNode(screen, child, imports, styles, missing, depth + 1, fields))
    .filter(Boolean);
  if (content !== undefined) return `${pad}<${open}>${content}</${component}>`;
  if (children.length === 0) return `${pad}<${open} />`;
  return `${pad}<${open}>\n${children.join('\n')}\n${pad}</${component}>`;
}

/** Whether a prop is bound to the screen's `form`. */
function usesFormRoot(screen: Screen): boolean {
  return Object.values(screen.nodes).some(
    (node) =>
      node.kind === 'component' &&
      Object.values(node.props).some((v) => v.type === 'binding' && v.source === 'form'),
  );
}

/**
 * Which of `names` the screen's code reads: the ones its props bind (`uiState`, an action, the
 * route params, the form) and the ones an expression, code node, hook or logic block mentions
 * (a hook result such as `cartResult`, `navigation`).
 */
function rootsUsed(screen: Screen, names: readonly string[]): Set<string> {
  const roots = new Set<string>();
  const code: string[] = [];
  for (const node of Object.values(screen.nodes)) {
    if (node.kind === 'code') {
      code.push(node.code.source);
      continue;
    }
    for (const value of Object.values(node.props)) {
      if (value.type === 'binding') {
        if (value.source === 'uiState') roots.add('uiState');
        else if (value.source === 'param') roots.add('routeParams');
        else if (value.source === 'form') roots.add('form');
        else if (value.source === 'handler' && names.includes(value.path)) roots.add(value.path);
      } else if (value.type === 'expression') code.push(value.code);
    }
  }
  // Hooks and logic blocks live in the screen too: they read these names the same way.
  for (const hook of screen.logic.hooks) code.push(...hookArguments(hook), hook.body?.source ?? '');
  for (const block of screen.logic.blocks) code.push(block.source);
  const text = code.join('\n');
  // Not after a dot: `route.params.count` does not read the hook result `count`.
  for (const name of names)
    if (new RegExp(`(?<![\\w$.])${escapeRegExp(name)}\\b`).test(text)) roots.add(name);
  return roots;
}

// ---------------------------------------------------------------------------
// Per-screen files
// ---------------------------------------------------------------------------

const blockImports = (imports: Imports, block: CodeBlock): void => {
  for (const line of block.imports) imports.raw(line);
};

const yupType = (field: FormField): string => {
  switch (field.type) {
    case 'number':
      return 'yup.number()';
    case 'boolean':
      return 'yup.boolean()';
    case 'date':
      return 'yup.date()';
    case 'email':
      return 'yup.string().email()';
    default:
      return 'yup.string()';
  }
};

const tsType = (field: FormField): string =>
  ({ number: 'number', boolean: 'boolean', date: 'Date' })[field.type as string] ?? 'string';

const sortedFields = (fields: readonly FormField[]) =>
  [...fields].sort((a, b) => byName(a.name, b.name));

const formNameOf = (name: string) => toPascalCase(slugOf(name));

function emitSchema(
  doc: RnjbDocument,
  screen: Screen,
  paths: ScreenPaths,
  layout: Layout,
): string | undefined {
  const forms = doc.forms.filter((form) => form.screenId === screen.id);
  if (forms.length === 0) return undefined;
  const imports = new Imports(paths.schema, layout);
  imports.raw("import * as yup from 'yup';");
  imports.local(paths.schemaHelper, 'createYupSchema');
  const message = (field: FormField, key: string): string => {
    const ref = field.messages[key];
    return ref ? imports.string(ref) : '';
  };
  const body = forms.map((form) => {
    const name = formNameOf(form.name);
    imports.local(paths.formModel, `${name}FormFields`, true);
    const fields = sortedFields(form.fields).map((field) => {
      let rule = yupType(field);
      if (field.required) {
        const text = message(field, 'required');
        rule += text ? `.required(${text})` : '.required()';
      }
      if (field.min !== undefined) {
        const text = message(field, 'min');
        rule += `.min(${field.min}${text ? `, ${text}` : ''})`;
      }
      if (field.max !== undefined) {
        const text = message(field, 'max');
        rule += `.max(${field.max}${text ? `, ${text}` : ''})`;
      }
      if (field.pattern) {
        imports.regex();
        const text = message(field, 'pattern');
        rule += `.matches(${access('regex', `${toCamelCase(slugOf(form.name))}.${field.name}`)}${text ? `, ${text}` : ''})`;
      }
      return `    ${keyOf(field.name)}: ${rule},`;
    });
    return `export const ${toCamelCase(slugOf(form.name))}Schema = createYupSchema<${name}FormFields>(\n  yup.object({\n${fields.join('\n')}\n  }),\n);\n`;
  });
  return `${imports.render()}${body.join('\n')}`;
}

/** `<Feature>FormFields`: the value shape shared by the schema and `useForm`. */
function emitFormModel(doc: RnjbDocument, screen: Screen): string | undefined {
  const forms = doc.forms.filter((form) => form.screenId === screen.id);
  if (forms.length === 0) return undefined;
  return forms
    .map((form) => {
      const fields = sortedFields(form.fields)
        .map((field) => `  ${keyOf(field.name)}${field.required ? '' : '?'}: ${tsType(field)};`)
        .join('\n');
      return `export interface ${formNameOf(form.name)}FormFields {\n${fields}\n}\n`;
    })
    .join('\n');
}

function handlerNames(screen: Screen): string[] {
  const names = new Set<string>();
  for (const node of Object.values(screen.nodes)) {
    if (node.kind !== 'component') continue;
    for (const value of Object.values(node.props))
      if (value.type === 'binding' && value.source === 'handler') names.add(value.path);
  }
  return [...names].sort();
}

interface RouteInfo {
  /** Route name of each screen, by screen id. */
  routes: Map<string, string>;
  /** Screens whose route receives params. */
  withParams: Set<string>;
  paramsType: string;
}

/** The screen's outgoing navigation: one `goTo<Route>` function per connection. */
function goToOf(doc: RnjbDocument, screen: Screen, route: RouteInfo) {
  return doc.connections
    .filter((connection) => connection.fromScreenId === screen.id)
    .map((connection) => {
      const target = route.routes.get(connection.toScreenId) ?? 'Screen';
      return {
        method: `goTo${target}`,
        target,
        params: route.withParams.has(connection.toScreenId),
      };
    });
}

/**
 * Older journeys read actions as `handlers.load()` in expressions, code and hooks; the screen
 * reads them by name now. Returns the screen rewritten and the action names found.
 */
function withoutHandlersObject(screen: Screen): { screen: Screen; actions: string[] } {
  const actions = new Set<string>();
  const fix = (text: string) =>
    text.replace(/\bhandlers\.(\w+)/g, (_, name: string) => {
      actions.add(name);
      return name;
    });
  const nodes = Object.fromEntries(
    Object.entries(screen.nodes).map(([id, node]): [string, DocumentNode] => [
      id,
      node.kind === 'code'
        ? { ...node, code: { ...node.code, source: fix(node.code.source) } }
        : {
            ...node,
            props: Object.fromEntries(
              Object.entries(node.props).map(([key, value]) => [
                key,
                value.type === 'expression' ? { ...value, code: fix(value.code) } : value,
              ]),
            ),
          },
    ]),
  );
  const hooks = screen.logic.hooks.map((hook) => ({
    ...hook,
    bindings: Object.fromEntries(
      Object.entries(hook.bindings).map(([key, value]) => [key, fix(value)]),
    ),
    ...(hook.body ? { body: { ...hook.body, source: fix(hook.body.source) } } : {}),
  }));
  return { screen: { ...screen, nodes, logic: { ...screen.logic, hooks } }, actions: [...actions] };
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

function emitViewModel(
  doc: RnjbDocument,
  screen: Screen,
  paths: ScreenPaths,
  layout: Layout,
  route: RouteInfo,
  missing: MissingCodec[],
  /** Actions the screen's code calls without binding them to a prop. */
  extraActions: readonly string[] = [],
  /** Filled with the names the view model returns, for the screen to read. */
  exposed: string[] = [],
): string {
  const routeName = route.routes.get(screen.id) as string;
  const imports = new Imports(paths.viewModel, layout);
  const goTo = goToOf(doc, screen, route);

  imports.add('react', 'useState');
  imports.local(paths.uiState, `${routeName}UiState`, true);
  const actions = [...new Set([...handlerNames(screen), ...extraActions])]
    .sort()
    .filter((name) => !goTo.some((entry) => entry.method === name))
    .filter((name) => {
      // A hand-edited path (`a.b`, `a-b`) cannot be a function name.
      if (!IDENTIFIER.test(name)) missing.push({ kind: 'handler', screen: screen.name, name });
      return IDENTIFIER.test(name);
    });
  const returned = [...actions, 'uiState'].sort(byName);
  exposed.push(...returned);
  return `${imports.render()}export function use${routeName}ScreenViewModel() {
  const [uiState] = useState<${routeName}UiState>({ status: ${q(screen.states[0]?.name ?? 'success')} });
${actions.map((name) => `  const ${name} = () => undefined;`).join('\n')}${actions.length > 0 ? '\n' : ''}
  return { ${returned.join(', ')} };
}
`;
}

function emitUiState(screen: Screen, pascal: string): string {
  const names = screen.states.length > 0 ? screen.states.map((state) => state.name) : ['success'];
  return `export type ${pascal}UiStatus = ${names.map(q).join(' | ')};\n\nexport interface ${pascal}UiState {\n  status: ${pascal}UiStatus;\n}\n`;
}

/** The lines of a screen's or component's hooks and its logic blocks, and the imports they need. */
function emitLogic(
  owner: Pick<Screen, 'logic' | 'name'>,
  imports: Imports,
  missing: MissingCodec[],
  reserved: readonly string[],
): { hooks: string[]; blocks: string[] } {
  const hooks: string[] = [];
  const variables = hookVariables(owner, reserved);
  for (const hook of owner.logic.hooks) {
    if (!hook.hook || !hook.library) {
      missing.push({ kind: 'hook', screen: owner.name, name: hook.hook || hook.id });
      continue;
    }
    imports.add(hook.library, hook.hook);
    if (isEffectUsage(hook)) {
      if (hook.body) blockImports(imports, hook.body);
      const deps = hook.dependencies
        .map((id) => variables.get(id))
        .filter((name) => name !== undefined);
      const lines = (hook.body?.source ?? '')
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => `    ${line}`)
        .join('\n');
      hooks.push(
        lines
          ? `  ${hook.hook}(() => {\n${lines}\n  }, [${deps.join(', ')}]);`
          : `  ${hook.hook}(() => {}, [${deps.join(', ')}]);`,
      );
    } else {
      hooks.push(`  ${hookDeclaration(hook, variables.get(hook.id) as string)}`);
    }
  }
  const blocks = owner.logic.blocks.map((block) => {
    blockImports(imports, block);
    return block.source;
  });
  return { hooks, blocks };
}

function emitScreen(
  doc: RnjbDocument,
  screen: Screen,
  pascal: string,
  missing: MissingCodec[],
  paths: ScreenPaths,
  layout: Layout,
  exposed: readonly string[],
  libraries: readonly LibraryPack[],
  route: RouteInfo,
): string {
  const imports = new Imports(paths.screen, layout);
  const styles = new StyleSheetEntries();
  const form = doc.forms.find((candidate) => candidate.screenId === screen.id);
  imports.local(paths.viewModel, `use${pascal}ScreenViewModel`);
  // Only the screen's form exists at runtime: its fields are the ones a control can bind.
  const fields = new Map<string, BoundField>();
  for (const field of form?.fields ?? []) {
    const node = field.nodeId === undefined ? undefined : screen.nodes[field.nodeId];
    if (!node) continue;
    const manifest =
      node.kind === 'component'
        ? libraries
            .find((pack) => pack.package === node.ref.package)
            ?.components.find((component) => component.name === node.ref.component)
        : undefined;
    fields.set(node.id, { field, binding: manifest?.formBinding });
  }
  const body = emitNode(screen, screen.rootId, imports, styles, missing, 2, fields);
  const goTo = goToOf(doc, screen, route);
  // The locals a screen declares only when something reads them (unused locals fail lint).
  const used = rootsUsed(screen, [
    ...exposed,
    ...goTo.map((entry) => entry.method),
    'routeParams',
    'navigation',
    'form',
  ]);
  const roots = exposed.filter((name) => used.has(name));
  // A prop bound to a field of a form the screen no longer has would read an undefined `form`.
  if (!form && (fields.size > 0 || usesFormRoot(screen)))
    missing.push({ kind: 'form', screen: screen.name, name: 'form.watch' });
  const setupLines: string[] = [];
  const routeName = route.routes.get(screen.id) as string;
  const goToUsed = goTo.filter((entry) => used.has(entry.method));
  const withNavigation = goToUsed.length > 0 || (goTo.length > 0 && used.has('navigation'));
  const withRoute = route.withParams.has(screen.id) && used.has('routeParams');
  if (withNavigation || withRoute) imports.local(paths.navigator, route.paramsType, true);
  if (withNavigation) {
    imports.add('@react-navigation/native', 'useNavigation');
    imports.addType('@react-navigation/native-stack', 'NativeStackNavigationProp');
    setupLines.push(
      `  const navigation = useNavigation<NativeStackNavigationProp<${route.paramsType}>>();`,
    );
  }
  if (withRoute) {
    imports.add('@react-navigation/native', 'useRoute');
    imports.addType('@react-navigation/native', 'RouteProp');
    setupLines.push(
      `  const { params: routeParams } = useRoute<RouteProp<${route.paramsType}, ${q(routeName)}>>();`,
    );
  }
  if (goToUsed.some((entry) => entry.params))
    imports.addType('@react-navigation/native', 'RouteProp');
  for (const entry of goToUsed)
    setupLines.push(
      entry.params
        ? `  const ${entry.method} = (nextParams: RouteProp<${route.paramsType}, ${q(entry.target)}>['params']) =>\n    navigation.navigate(${q(entry.target)}, nextParams);`
        : `  const ${entry.method} = () => navigation.navigate(${q(entry.target)});`,
    );
  if (form && (used.has('form') || fields.size > 0)) {
    const camel = toCamelCase(slugOf(form.name));
    const fieldsType = `${formNameOf(form.name)}FormFields`;
    imports.add('react-hook-form', 'useForm');
    imports.add('@hookform/resolvers/yup', 'yupResolver');
    imports.local(paths.schema, `${camel}Schema`);
    imports.local(paths.formModel, fieldsType, true);
    const defaults = sortedFields(form.fields)
      .filter((field) => field.defaultValue !== undefined)
      .map((field) => `${keyOf(field.name)}: ${JSON.stringify(field.defaultValue)}`);
    setupLines.push(
      `  const form = useForm<${fieldsType}>({`,
      ...(defaults.length > 0 ? [`    defaultValues: { ${defaults.join(', ')} },`] : []),
      `    mode: ${q(form.mode ?? 'onTouched')},`,
      `    resolver: yupResolver(${camel}Schema),`,
      `  });`,
    );
  }
  const logic = emitLogic(screen, imports, missing, [
    ...exposed,
    ...goTo.map((entry) => entry.method),
  ]);
  setupLines.push(...logic.hooks);
  const blocks = logic.blocks;
  const viewModel =
    roots.length > 0
      ? `  const { ${roots.join(', ')} } = use${pascal}ScreenViewModel();`
      : `  use${pascal}ScreenViewModel();`;
  if (styles.entries.length > 0) imports.add('react-native', 'StyleSheet');
  const sheet =
    styles.entries.length > 0
      ? `\nconst styles = StyleSheet.create({\n${styles.entries
          .map(({ key, body: entries }) => `  ${key}: { ${entries.join(', ')} },`)
          .join('\n')}\n});\n`
      : '';
  return `${imports.render()}${blocks.length > 0 ? `${blocks.join('\n\n')}\n\n` : ''}export function ${pascal}Screen() {
${viewModel}${setupLines.length > 0 ? `\n${setupLines.join('\n')}` : ''}

  return (
${body || '    <></>'}
  );
}
${sheet}`;
}

const TS_PROP_TYPES = {
  string: 'string',
  number: 'number',
  boolean: 'boolean',
  function: '() => void',
  unknown: 'unknown',
} as const;

function emitComponentProps(component: JourneyComponent): string {
  const body = component.props
    .map((prop) => `  ${keyOf(prop.name)}?: ${TS_PROP_TYPES[prop.type]};`)
    .join('\n');
  return `export interface ${component.name}Props {\n${body}\n}\n`;
}

/** A journey component's file: the same JSX, styles and logic as a screen, its props as parameters. */
function emitComponent(
  component: JourneyComponent,
  files: { component: string; props: string },
  missing: MissingCodec[],
  layout: Layout,
  /** Hook results of the screens that use it: names it cannot read. */
  outer: ReadonlySet<string>,
): string {
  const owner: Screen = { ...component, states: [] };
  const imports = new Imports(files.component, layout);
  const styles = new StyleSheetEntries();
  // A form or view-model binding has nothing to read inside a component: Task 2 turns them into props.
  for (const node of Object.values(component.nodes))
    if (
      node.kind === 'component' &&
      Object.values(node.props).some((v) => v.type === 'binding' && v.source !== 'prop')
    )
      missing.push({ kind: 'component', screen: component.name, name: node.name ?? node.id });
  // Code that reads a hook of the screen it came from has no such name here.
  const own = new Set([
    ...component.props.map((prop) => prop.name),
    ...component.logic.hooks.flatMap((hook) => hookNames(owner, hook.id)),
  ]);
  const foreign = [...outer].filter((name) => !own.has(name));
  for (const node of Object.values(component.nodes)) {
    const texts =
      node.kind === 'code'
        ? [node.code.source]
        : Object.values(node.props).flatMap((value) =>
            value.type === 'expression' ? [value.code] : [],
          );
    if (texts.some((text) => foreign.some((name) => readsName(text, name))))
      missing.push({ kind: 'component', screen: component.name, name: node.name ?? node.id });
  }
  const body = emitNode(owner, owner.rootId, imports, styles, missing, 2);
  const logic = emitLogic(
    owner,
    imports,
    missing,
    component.props.map((prop) => prop.name),
  );
  // Only the props the component reads are destructured (unused locals fail lint).
  const names = component.props.map((prop) => prop.name);
  const read = rootsUsed(owner, names);
  for (const node of Object.values(component.nodes))
    if (node.kind === 'component')
      for (const value of Object.values(node.props))
        if (value.type === 'binding' && value.source === 'prop') read.add(value.path);
  const used = names.filter((name) => read.has(name)).sort(byName);
  const typeName = `${component.name}Props`;
  if (used.length > 0) imports.local(files.props, typeName, true);
  if (styles.entries.length > 0) imports.add('react-native', 'StyleSheet');
  const sheet =
    styles.entries.length > 0
      ? `\nconst styles = StyleSheet.create({\n${styles.entries
          .map(({ key, body: entries }) => `  ${key}: { ${entries.join(', ')} },`)
          .join('\n')}\n});\n`
      : '';
  const setup = logic.hooks.length > 0 ? `${logic.hooks.join('\n')}\n\n` : '';
  return `${imports.render()}${logic.blocks.length > 0 ? `${logic.blocks.join('\n\n')}\n\n` : ''}export const ${component.name} = (${used.length > 0 ? `{ ${used.join(', ')} }: ${typeName}` : ''}) => {
${setup}  return (
${body || '    <></>'}
  );
};
${sheet}`;
}

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

type TextTree = { [key: string]: TextTree | string };

/** Dotted keys nest (`errors.required` -> `strings.errors.required`); clashing ones stay flat. */
function stringsTree(strings: Record<string, string>): { tree: TextTree; flat: Set<string> } {
  const tree: TextTree = {};
  const flat = new Set<string>();
  for (const key of Object.keys(strings).sort()) {
    const parts = key.split('.');
    let level = tree;
    let clash = parts.some((part) => part === '');
    for (const part of parts.slice(0, -1)) {
      if (clash) break;
      const next = level[part];
      if (typeof next === 'string') clash = true;
      else level = next ?? (level[part] = {});
    }
    const last = parts.at(-1) as string;
    if (clash || level[last] !== undefined) flat.add(key);
    else level[last] = strings[key] as string;
  }
  for (const key of flat) tree[key] = strings[key] as string;
  return { tree, flat };
}

function renderTree(tree: TextTree, depth = 1): string {
  const pad = '  '.repeat(depth);
  return Object.keys(tree)
    .sort(byName)
    .map((key) => {
      const value = tree[key] as TextTree | string;
      return typeof value === 'string'
        ? `${pad}${keyOf(key)}: ${q(value)},`
        : `${pad}${keyOf(key)}: {\n${renderTree(value, depth + 1)}\n${pad}},`;
    })
    .join('\n');
}

// ---------------------------------------------------------------------------
// Project
// ---------------------------------------------------------------------------

/** Bare packages a generated file imports (`react`, `@scope/pkg`), not relative paths. */
function importedPackages(files: Files): string[] {
  const found = new Set<string>();
  for (const [path, text] of Object.entries(files)) {
    if (!/\.tsx?$/.test(path)) continue;
    for (const [, specifier] of text.matchAll(/from '([^.'][^']*)'/g)) {
      const parts = (specifier as string).split('/');
      found.add(parts[0]?.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] as string));
    }
  }
  return [...found].sort();
}

export interface EmitOptions {
  /** The team's dependency template (`rnjb.team.json`, §7.6); the profile's when absent. */
  dependencyTemplate?: TeamConfig['dependencyTemplate'];
  /** The workspace's library packs: each bound control takes its field through `formBinding`. */
  libraries?: readonly LibraryPack[];
}

/** A type text with the journey's model names turned into their `DomainModel` symbols. */
const domainTypes = (type: string, models: ReadonlyMap<string, string>): string =>
  type.replace(/\b[A-Za-z_]\w*\b/g, (word) => models.get(word) ?? word);

export function emitProject(
  doc: RnjbDocument,
  profile: ProfilePack,
  options: EmitOptions = {},
): EmitResult {
  const { folders, fileSuffixes: suffix } = profile.conventions;
  const names = deriveNames(doc.meta.slug, profile.conventions.nameTemplates);
  const files: Files = {};
  const missing: MissingCodec[] = [];
  const slugs = screenSlugs(doc.screens);
  const navigatorFile = `${folders.navigation}/${doc.meta.slug}.navigator.tsx`;
  const schemasDir = folders.schemas ?? `${posix.dirname(folders.screens as string)}/schemas`;
  const screenPaths = (slug: string): ScreenPaths => {
    const dir = `${folders.screens}/${slug}`;
    return {
      screen: `${dir}/${slug}${suffix.screen}`,
      viewModel: `${dir}/${slug}${suffix.viewModel}`,
      uiState: `${dir}/${slug}${suffix.uiState}`,
      schema: `${dir}/${slug}${suffix.schema}`,
      formModel: `${dir}/model/${slug}${suffix.model}`,
      schemaHelper: `${schemasDir}/create-yup.schema.ts`,
      navigator: navigatorFile,
    };
  };

  // Journey components: used by one screen they sit next to it, by several (or marked) they are shared.
  const kebab = (name: string) => slugOf(name.replace(/([a-z0-9])([A-Z])/g, '$1-$2'));
  const componentPaths = new Map<string, { component: string; props: string }>();
  for (const component of doc.components ?? []) {
    const users = new Set(instancesOf(doc, component.id).map(({ screenId }) => screenId));
    if (users.size === 0) continue;
    const [only] = [...users];
    const dir =
      component.shared || users.size > 1
        ? `${folders.screens}/components`
        : `${folders.screens}/${slugs.get(only as string)}/components`;
    const file = kebab(component.name);
    const target = `${dir}/${file}/${file}.tsx`;
    if ([...componentPaths.values()].some((other) => other.component === target)) {
      missing.push({
        kind: 'component',
        screen: component.name,
        name: `${target} (file name taken)`,
      });
      continue;
    }
    componentPaths.set(component.id, {
      component: target,
      props: `${dir}/${file}/${file}${suffix.props ?? '.props.ts'}`,
    });
  }

  const { tree, flat } = stringsTree(doc.strings);
  const layout: Layout = {
    values: folders.values as string,
    flatStrings: flat,
    components: new Map(
      (doc.components ?? []).flatMap((component) => {
        const where = componentPaths.get(component.id);
        return where
          ? [
              [
                component.id,
                {
                  name: component.name,
                  file: where.component,
                  props: new Set(component.props.map((prop) => prop.name)),
                },
              ] as const,
            ]
          : [];
      }),
    ),
  };
  files[`${folders.values}/strings.ts`] =
    `export const strings = {\n${renderTree(tree)}\n} as const;\n`.replace('{\n\n}', '{}');

  type TokenTree = { [key: string]: TokenTree | string | number };
  const tokens: TokenTree = {};
  // Placeholders until the design system fills them in: a number where the token is spacing, so
  // the generated styles type-check, else the token's own name.
  const collect = (
    value: { type: string; group?: string; name?: string } | undefined,
    spacing = false,
  ): void => {
    if (value?.type !== 'token' || !value.group || !value.name) return;
    let level = tokens;
    for (const part of value.group.split('.').filter(Boolean)) {
      const next = level[part];
      level = typeof next === 'object' ? next : (level[part] = {});
    }
    if (spacing || typeof level[value.name] !== 'number')
      level[value.name] = spacing ? 0 : `${value.group}.${value.name}`;
  };
  for (const screen of doc.screens) {
    for (const node of Object.values(screen.nodes)) {
      if (node.kind !== 'component') continue;
      Object.values(node.props).forEach((value) => collect(value));
      [
        ...Object.values(node.spacing.margin ?? {}),
        ...Object.values(node.spacing.padding ?? {}),
        node.spacing.gap,
      ].forEach((value) => collect(value, true));
    }
  }
  const sortKeys = (tree: TokenTree): TokenTree =>
    Object.fromEntries(
      Object.keys(tree)
        .sort()
        .map((key) => {
          const value = tree[key] as TokenTree | string | number;
          return [key, typeof value === 'object' ? sortKeys(value) : value];
        }),
    );
  // JSON keys are always quoted, so names like `primary-500` stay valid TypeScript.
  files[`${folders.values}/tokens.ts`] =
    `// Token names used by the journey. Fill in the values from the design system.\nexport const tokens = ${JSON.stringify(sortKeys(tokens), null, 2)} as const;\n`;

  // Regular expressions live in values/regex.ts (values rule), one group per form.
  const patterns = doc.forms.flatMap((form) =>
    sortedFields(form.fields)
      .filter((field) => field.pattern)
      .map((field) => ({ form: toCamelCase(slugOf(form.name)), field })),
  );
  if (patterns.length > 0) {
    const groups = new Map<string, string[]>();
    for (const { form, field } of patterns)
      groups.set(form, [
        ...(groups.get(form) ?? []),
        `    ${keyOf(field.name)}: new RegExp(${q(field.pattern as string)}),`,
      ]);
    files[`${folders.values}/regex.ts`] = `export const regex = {\n${[...groups]
      .sort(([a], [b]) => byName(a, b))
      .map(([form, lines]) => `  ${form}: {\n${lines.join('\n')}\n  },`)
      .join('\n')}\n} as const;\n`;
  }

  // Core: Result and ServiceError, as the gateways return them (domain-gateway rule).
  const resultFile = `${folders.coreResult}/result.ts`;
  const errorFile = `${folders.coreError}/service-error.ts`;
  files[errorFile] =
    `export class ServiceError extends Error {\n  constructor(\n    readonly code: string,\n    message?: string,\n  ) {\n    super(message ?? code);\n  }\n}\n`;
  files[resultFile] =
    `import type { ServiceError } from ${q(importPath(resultFile, errorFile))};\n\nexport type Result<T, E = ServiceError> = { error: E; ok: false } | { ok: true; value: T };\n\nexport const Result = {\n  failure: <E>(error: E): Result<never, E> => ({ error, ok: false }),\n  success: <T>(value: T): Result<T, never> => ({ ok: true, value }),\n};\n`;

  // Domain models: `<name>.domain-model.ts` exporting `<Name>DomainModel` (naming rule).
  const domainModels = new Map(
    doc.data.models.map((model) => [
      toPascalCase(slugOf(model.name)),
      `${toPascalCase(slugOf(model.name))}DomainModel`,
    ]),
  );
  const modelFileOf = (name: string) =>
    `${folders.domain}/model/${slugOf(name)}${suffix.domainModel ?? suffix.model}`;
  for (const model of doc.data.models) {
    files[modelFileOf(model.name)] =
      `export interface ${domainModels.get(toPascalCase(slugOf(model.name)))} {\n${[...model.fields]
        .sort((a, b) => byName(a.name, b.name))
        .map((field) => `  ${field.name}${field.optional ? '?' : ''}: ${field.type};`)
        .join('\n')}\n}\n`;
  }
  if (doc.data.gateways.length > 0) {
    const pascal = toPascalCase(doc.meta.slug);
    const modelFiles = new Map(
      doc.data.models.map((model) => [
        domainModels.get(toPascalCase(slugOf(model.name))) as string,
        modelFileOf(model.name),
      ]),
    );
    const typed = (type: string) => domainTypes(type, domainModels);
    const used = doc.data.gateways.flatMap((method) => [
      typed(method.input ?? ''),
      typed(method.output),
    ]);
    const modelImport = (fromFile: string): string =>
      [...modelFiles]
        .filter(([name]) => used.some((type) => new RegExp(`\\b${name}\\b`).test(type)))
        .map(([name, file]) => `import type { ${name} } from ${q(importPath(fromFile, file))};\n`)
        .join('');
    const gatewayFile = `${folders.domain}/gateway/${doc.meta.slug}.gateway.ts`;
    const implFile = `${folders.data}/gateway/${doc.meta.slug}.gateway.impl.ts`;
    const signature = (method: (typeof doc.data.gateways)[number]) =>
      `${method.name}(${method.input ? `input: ${typed(method.input)}` : ''}): Promise<Result<${typed(method.output)}, ServiceError>>`;
    const methods = [...doc.data.gateways].sort((a, b) => byName(a.name, b.name));
    files[gatewayFile] =
      `${modelImport(gatewayFile)}import type { Result } from ${q(importPath(gatewayFile, resultFile))};\nimport type { ServiceError } from ${q(importPath(gatewayFile, errorFile))};\n\nexport interface ${pascal}Gateway {\n${methods
        .map((method) => `  ${signature(method)};`)
        .join('\n')}\n}\n`;
    files[implFile] =
      `${modelImport(implFile)}import { Result } from ${q(importPath(implFile, resultFile))};\nimport { ServiceError } from ${q(importPath(implFile, errorFile))};\nimport type { ${pascal}Gateway } from ${q(importPath(implFile, gatewayFile))};\n\nexport const create${pascal}Gateway = (baseUrl: string): ${pascal}Gateway => ({\n${methods
        .map((method) =>
          method.body
            ? `  ${method.name}: ${method.body.source.trim()},`
            : `  async ${signature(method)} {\n    const response = await fetch(\`\${baseUrl}${method.path}\`, {\n      method: ${q(method.httpMethod)},${method.input && method.httpMethod !== 'GET' ? '\n      body: JSON.stringify(input),' : ''}\n    });\n    if (!response.ok) return Result.failure(new ServiceError(String(response.status)));\n    return Result.success((await response.json()) as ${typed(method.output)});\n  },`,
        )
        .join('\n')}\n});\n`;
  }

  // Routes: one per screen, and which of them take params.
  const routes = new Map(
    doc.screens.map((screen) => [screen.id, toPascalCase(slugs.get(screen.id) as string)]),
  );
  const routeParamsOf = (screenId: string) =>
    doc.connections.find((connection) => connection.toScreenId === screenId)?.params ?? [];
  const route: RouteInfo = {
    routes,
    withParams: new Set(
      doc.screens.filter((screen) => routeParamsOf(screen.id).length > 0).map((s) => s.id),
    ),
    paramsType: names.params as string,
  };

  // Screens.
  if (doc.forms.length > 0) {
    files[`${schemasDir}/create-yup.schema.ts`] =
      `import type * as yup from 'yup';\n\n/** Types a schema with its form fields model (schemas rule). */\nexport const createYupSchema = <T extends object>(schema: yup.ObjectSchema<T>) => schema;\n`;
  }
  const screenFiles: EmitResult['screenFiles'] = {};
  for (const original of doc.screens) {
    const { screen, actions } = withoutHandlersObject(original);
    const slug = slugs.get(screen.id) as string;
    const pascal = toPascalCase(slug);
    const paths = screenPaths(slug);
    screenFiles[screen.id] = {
      screen: paths.screen,
      viewModel: paths.viewModel,
      uiState: paths.uiState,
    };
    const exposed: string[] = [];
    files[paths.viewModel] = emitViewModel(
      doc,
      screen,
      paths,
      layout,
      route,
      missing,
      actions,
      exposed,
    );
    files[paths.screen] = emitScreen(
      doc,
      screen,
      pascal,
      missing,
      paths,
      layout,
      exposed,
      options.libraries ?? [],
      route,
    );
    files[paths.uiState] = emitUiState(screen, pascal);
    const schema = emitSchema(doc, screen, paths, layout);
    if (schema) files[paths.schema] = schema;
    const model = emitFormModel(doc, screen);
    if (model) files[paths.formModel] = model;
  }

  const componentFiles: EmitResult['componentFiles'] = {};
  for (const component of doc.components ?? []) {
    const where = componentPaths.get(component.id);
    if (!where) continue;
    componentFiles[component.id] = where;
    files[where.props] = emitComponentProps(component);
    const outer = new Set(
      instancesOf(doc, component.id).flatMap(({ screenId }) => {
        const screen = doc.screens.find((candidate) => candidate.id === screenId);
        return screen ? screen.logic.hooks.flatMap((hook) => hookNames(screen, hook.id)) : [];
      }),
    );
    files[where.component] = emitComponent(component, where, missing, layout, outer);
  }

  // Navigation.
  const typeOfRoute = (screenId: string): string => {
    const params = [...routeParamsOf(screenId)].sort((a, b) => byName(a.name, b.name));
    if (params.length === 0) return 'undefined';
    return `{ ${params.map((param) => `${param.name}${param.optional ? '?' : ''}: ${param.type}`).join('; ')} }`;
  };
  const initial =
    doc.screens.find((screen) => screen.id === doc.board.initialScreenId) ?? doc.screens[0];
  const byRoute = [...doc.screens].sort((a, b) =>
    byName(routes.get(a.id) as string, routes.get(b.id) as string),
  );
  files[navigatorFile] =
    `import { createNativeStackNavigator } from '@react-navigation/native-stack';
${doc.screens
  .map((screen) => {
    const slug = slugs.get(screen.id) as string;
    return `import { ${toPascalCase(slug)}Screen } from ${q(importPath(navigatorFile, screenPaths(slug).screen))};`;
  })
  .join('\n')}

export type ${names.params} = {
${byRoute.map((screen) => `  ${routes.get(screen.id)}: ${typeOfRoute(screen.id)};`).join('\n')}
};

const Stack = createNativeStackNavigator<${names.params}>();

export function ${names.navigator}() {
  return (
    <Stack.Navigator${initial ? ` initialRouteName=${q(routes.get(initial.id) as string)}` : ''}>
${doc.screens
  .map((screen) => {
    const pascal = routes.get(screen.id) as string;
    return `      <Stack.Screen name=${q(pascal)} component={${pascal}Screen} />`;
  })
  .join('\n')}
    </Stack.Navigator>
  );
}
`;

  // Public API (public-api rule): the root barrel re-exports `public`, which exposes only the
  // feature component and its props; the component composes the navigator.
  const publicDir = folders.public as string;
  const rootIndex = `${posix.dirname(publicDir)}/index.tsx`;
  const componentFile = `${publicDir}/${names.component}.tsx`;
  const propsFile = `${publicDir}/${doc.meta.slug}-props.ts`;
  const publicIndex = `${publicDir}/index.ts`;
  files[rootIndex] =
    `export * from ${q(importPath(rootIndex, `${publicDir}/index.ts`).replace(/\/index$/, ''))};\n`;
  files[propsFile] =
    `/** What the host app passes to ${names.component}. */\nexport type ${names.props as string} = Record<string, never>;\n`;
  // A plain function, not React.FC (ts-react-fc rule); the props type stays the host contract.
  files[componentFile] =
    `import { ${names.navigator} } from ${q(importPath(componentFile, navigatorFile))};\n\nexport function ${names.component}() {\n  return <${names.navigator} />;\n}\n`;
  files[publicIndex] =
    `export { ${names.component} } from ${q(importPath(publicIndex, componentFile))};\nexport type { ${names.props as string} } from ${q(importPath(publicIndex, propsFile))};\n`;

  // Packages the code imports: form libraries are runtime dependencies (forms rule), the rest
  // peers, at the journey's version when it has one.
  const template = options.dependencyTemplate?.library ?? profile.conventions.packageJson.library;
  const { packageManager, npmrc } = profile.conventions.packageJson.library;
  const versionOf = (pkg: string) =>
    doc.libraries.find((library) => library.package === pkg)?.version ?? '*';
  const imported = importedPackages(files);
  const pick = (runtime: boolean) =>
    Object.fromEntries(
      imported
        .filter((pkg) => FORM_RUNTIME.includes(pkg) === runtime)
        .map((pkg) => [pkg, versionOf(pkg)]),
    );
  files['package.json'] = `${JSON.stringify(
    {
      name: names.package,
      version: '0.1.0',
      main: rootIndex,
      ...(packageManager ? { packageManager } : {}),
      dependencies: { ...pick(true), ...template.dependencies },
      devDependencies: template.devDependencies,
      peerDependencies: {
        ...pick(false),
        ...Object.fromEntries(doc.libraries.map((library) => [library.package, library.version])),
        ...template.peerDependencies,
      },
    },
    null,
    2,
  )}\n`;
  if (npmrc && npmrc.length > 0) files['.npmrc'] = `${npmrc.join('\n')}\n`;

  return { files, missing, screenFiles, componentFiles };
}
