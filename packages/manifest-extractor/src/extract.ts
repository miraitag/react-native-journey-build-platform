import { promises as fs } from 'node:fs';
import path from 'node:path';
import { RnjbError } from '@rnjb/core';
import type {
  ComponentManifest,
  HookManifest,
  PropItemManifest,
  PropManifest,
} from '@rnjb/pack-schema';
import { analyse, ts, type Analysis } from '@rnjb/ts-analysis';

/**
 * Extracts a library manifest from its public entry point (§7.1 step 2): exported components,
 * their props (type, optionality, default), variants and a suggested category.
 * Props inherited from other packages (for example `ViewProps`) are not listed: the manifest
 * describes what the library itself declares.
 */

export interface ExtractedLibrary {
  package: string;
  packageVersion: string;
  /** Entry point relative to the library root, with `/` separators. */
  entry: string;
  components: ComponentManifest[];
  /** Exported `use*` functions, with their signature and JSDoc. */
  hooks: HookManifest[];
}

export interface ExtractOptions {
  /** When set, the `name` in `package.json` must match (RNJB-102). */
  expectedPackage?: string;
}

const COMPONENT_NAME = /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/;
const GENERIC_FOLDERS = new Set([
  'src',
  'lib',
  'dist',
  'build',
  'components',
  'typescript',
  'module',
]);
const NODE_TYPE = /\b(ReactNode|ReactElement|ReactChild|JSX\.Element|Element)\b/;
const SKIPPED_PROPS = new Set(['key', 'ref']);

const isInside = (root: string, target: string) => {
  const relative = path.relative(root, target);
  return !relative.startsWith('..') && !path.isAbsolute(relative);
};

interface PackageJson {
  name?: unknown;
  version?: unknown;
  source?: unknown;
  types?: unknown;
  typings?: unknown;
}

async function readPackage(
  root: string,
): Promise<{ name: string; version: string; json: PackageJson }> {
  let json: PackageJson;
  try {
    json = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')) as PackageJson;
  } catch (cause) {
    throw new RnjbError('RNJB-101', { path: root }, { cause });
  }
  if (typeof json.name !== 'string' || typeof json.version !== 'string') {
    throw new RnjbError('RNJB-502', { file: path.join(root, 'package.json') });
  }
  return { name: json.name, version: json.version, json };
}

const isFile = (file: string) =>
  fs.stat(file).then(
    (stat) => stat.isFile(),
    () => false,
  );

/**
 * `source` first (real types, with defaults), then `types`; both must stay inside the library.
 * A folder resolves to its index, as TypeScript does (`react-native` declares `"types": "types"`).
 */
async function findEntry(root: string, json: PackageJson): Promise<string> {
  const candidates = [json.source, json.types, json.typings].filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  );
  for (const candidate of candidates) {
    const absolute = path.resolve(root, candidate);
    if (!isInside(root, absolute)) throw new RnjbError('RNJB-403', { path: candidate });
    for (const file of [
      absolute,
      ...['index.d.ts', 'index.ts', 'index.tsx'].map((index) => path.join(absolute, index)),
    ]) {
      if (await isFile(file)) return file;
    }
  }
  throw new RnjbError('RNJB-104', { package: String(json.name) });
}

export async function extractManifest(
  rootPath: string,
  options: ExtractOptions = {},
): Promise<ExtractedLibrary> {
  const root = await fs.realpath(rootPath).catch((cause: unknown) => {
    throw new RnjbError('RNJB-101', { path: rootPath }, { cause });
  });
  const pkg = await readPackage(root);
  if (options.expectedPackage && pkg.name !== options.expectedPackage) {
    throw new RnjbError('RNJB-102', { expected: options.expectedPackage, found: pkg.name });
  }
  const entryFile = await findEntry(root, pkg.json);
  const analysis = analyse(entryFile);
  const components = extractComponents(analysis, root);
  return {
    package: pkg.name,
    packageVersion: pkg.version,
    entry: path.relative(root, entryFile).split(path.sep).join('/'),
    components,
    hooks: extractHooks(analysis, pkg.name),
  };
}

const HOOK_NAME = /^use[A-Z0-9]/;

/** Exported functions named `use*`: what a screen of this library's users can call. */
export function extractHooks({ checker, entry }: Analysis, library: string): HookManifest[] {
  const moduleSymbol = checker.getSymbolAtLocation(entry);
  if (!moduleSymbol) return [];
  const hooks: HookManifest[] = [];
  for (const exported of checker.getExportsOfModule(moduleSymbol)) {
    if (!HOOK_NAME.test(exported.name)) continue;
    const symbol =
      exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
    const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0];
    if (!declaration || !(symbol.flags & ts.SymbolFlags.Value)) continue;
    const [signature] = checker.getTypeOfSymbolAtLocation(symbol, declaration).getCallSignatures();
    if (!signature) continue;
    const description = ts
      .displayPartsToString(symbol.getDocumentationComment(checker))
      .trim()
      .split(/\n\s*\n/)[0];
    hooks.push({
      name: exported.name,
      importPath: library,
      library,
      signature: `${exported.name}${checker.signatureToString(signature)}`,
      // An effect takes a callback the screen writes (`useFocusEffect(() => …)`).
      isEffect: /Effect$/.test(exported.name),
      allowedLayers: ['presentation'],
      ...(description ? { description } : {}),
    });
  }
  return hooks.sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------

function extractComponents(
  { program, checker, entry }: Analysis,
  root: string,
): ComponentManifest[] {
  const moduleSymbol = checker.getSymbolAtLocation(entry);
  if (!moduleSymbol) return [];
  const seen = new Set<ts.Symbol>();
  const components: ComponentManifest[] = [];

  const isExternal = (declaration: ts.Declaration): boolean => {
    const file = declaration.getSourceFile();
    return program.isSourceFileDefaultLibrary(file) || file.fileName.includes('/node_modules/');
  };

  const exports = checker.getExportsOfModule(moduleSymbol);
  const exportedNames = new Set(exports.map((exported) => exported.name));
  for (const exported of exports) {
    const symbol =
      exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
    const name = exported.name;
    if (seen.has(symbol) || !COMPONENT_NAME.test(name) || !(symbol.flags & ts.SymbolFlags.Value)) {
      continue;
    }
    // `declare class ViewComponent` / `ViewBase` are the scaffolding of `View` in a `.d.ts`.
    const scaffolding = /^(.+)(?:Base|Component)$/.exec(name)?.[1];
    if (scaffolding && exportedNames.has(scaffolding)) continue;
    const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0];
    if (!declaration) continue;
    const props = componentProps(checker, symbol, declaration);
    if (!props) continue;
    seen.add(symbol);

    const defaults = defaultsOf(declaration);
    const manifestProps: PropManifest[] = (
      props === 'none' ? [] : checker.getPropertiesOfType(props)
    )
      .filter((prop) => !SKIPPED_PROPS.has(prop.name))
      .filter((prop) => {
        const declared = prop.declarations?.[0];
        return declared !== undefined && !isExternal(declared);
      })
      .map((prop) => propManifest(program, checker, prop, defaults))
      .sort((a, b) => a.name.localeCompare(b.name));

    const category = categoryOf(declaration, root);
    const variantProps = manifestProps
      .filter((prop) => prop.kind === 'enum')
      .map((prop) => prop.name);
    const combinations =
      props === 'none'
        ? []
        : combinationsOf(
            program,
            checker,
            props,
            declaration,
            manifestProps.map((prop) => prop.name),
          );
    components.push({
      name,
      ...(category ? { category } : {}),
      origin: 'extracted',
      props: manifestProps,
      ...(variantProps.length > 0 ? { variantProps } : {}),
      ...(combinations.length > 1 ? { combinations } : {}),
      nesting: { acceptsChildren: manifestProps.some((prop) => prop.name === 'children') },
    });
  }
  return components.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Props typed as a union of shapes admit only some values together (an icon `name` per
 * `category`). Each shape gives the literals it admits for its enum props, and none for any prop
 * it forbids (`customSize?: never` unless `size` is `'custom'`).
 */
function combinationsOf(
  program: ts.Program,
  checker: ts.TypeChecker,
  props: ts.Type,
  declaration: ts.Declaration,
  names: readonly string[],
): Record<string, (string | number)[]>[] {
  if (!props.isUnion() || names.length === 0) return [];
  const seen = new Set<string>();
  const combinations: Record<string, (string | number)[]>[] = [];
  for (const member of props.types) {
    const combination: Record<string, (string | number)[]> = {};
    for (const name of names) {
      const symbol = member.getProperty(name);
      if (!symbol) continue;
      const type = checker.getNonNullableType(
        checker.getTypeOfSymbolAtLocation(symbol, declaration),
      );
      if (type.flags & ts.TypeFlags.Never) combination[name] = [];
      else {
        const { kind, options } = classify(program, checker, type, '', MAX_OBJECT_DEPTH);
        if (kind === 'enum' && options) combination[name] = options;
      }
    }
    const key = JSON.stringify(combination);
    if (Object.keys(combination).length === 0 || seen.has(key)) continue;
    seen.add(key);
    combinations.push(combination);
  }
  return combinations;
}

/** The props type of a function, class or wrapped (memo / forwardRef) component. */
function componentProps(
  checker: ts.TypeChecker,
  symbol: ts.Symbol,
  declaration: ts.Declaration,
): ts.Type | 'none' | undefined {
  const type = checker.getTypeOfSymbolAtLocation(symbol, declaration);
  // A context is callable as its Provider, but it is not something to place on a screen.
  if (type.getProperty('Provider') && type.getProperty('Consumer')) return undefined;
  const [signature] = type.getCallSignatures();
  if (signature) {
    // Outside `.tsx`, only functions that return a React node are components (`PlatformColor`
    // in a `.d.ts` is a utility).
    const file = declaration.getSourceFile().fileName;
    const returns = checker.typeToString(signature.getReturnType());
    if (!file.endsWith('.tsx') && !NODE_TYPE.test(returns)) return undefined;
    const parameter = signature.parameters[0];
    if (!parameter) return 'none';
    return checker.getTypeOfSymbolAtLocation(parameter, declaration);
  }
  const [construct] = type.getConstructSignatures();
  if (construct) {
    const instance = construct.getReturnType();
    const propsSymbol = instance.getProperty('props');
    return propsSymbol ? checker.getTypeOfSymbolAtLocation(propsSymbol, declaration) : undefined;
  }
  return undefined;
}

const MAX_OBJECT_DEPTH = 3;
const MAX_OBJECT_FIELDS = 32;
const OPAQUE_OBJECT_TYPE =
  /\b(StyleProp|ViewStyle|TextStyle|ImageStyle|Ref|RefObject|MutableRefObject|ComponentRef|Animated|ImageSourcePropType)\b/;

function propManifest(
  program: ts.Program,
  checker: ts.TypeChecker,
  prop: ts.Symbol,
  defaults: ReadonlyMap<string, string | number | boolean | null>,
  depth = 0,
  seen: ReadonlySet<ts.Type> = new Set(),
): PropManifest {
  const declaration = prop.declarations?.[0];
  const optional = Boolean(prop.flags & ts.SymbolFlags.Optional);
  const rawType = declaration
    ? checker.getTypeOfSymbolAtLocation(prop, declaration)
    : checker.getDeclaredTypeOfSymbol(prop);
  const type = checker.getNonNullableType(rawType);
  const written =
    declaration &&
    (ts.isPropertySignature(declaration) || ts.isPropertyDeclaration(declaration)) &&
    declaration.type
      ? declaration.type.getText()
      : checker.typeToString(type, declaration, ts.TypeFormatFlags.NoTruncation);
  const { kind, options, fields, item } = classify(program, checker, type, written, depth, seen);
  const fallback = defaults.get(prop.name);
  const slot = prop.name === 'children' ? undefined : slotOf(checker, type, written);
  return {
    name: prop.name,
    type: written,
    kind,
    ...(options ? { options } : {}),
    ...(slot ? { slot } : {}),
    ...(fields && fields.length > 0 ? { fields } : {}),
    ...(item ? { item } : {}),
    optional,
    ...(fallback !== undefined ? { default: fallback } : {}),
    origin: 'extracted',
  };
}

const ELEMENT_NAMES = new Set(['ReactElement', 'ReactPortal', 'Element', 'ReactNode']);
const COMPONENT_TYPE = /\b(ComponentType|FC|FunctionComponent|ComponentClass|ElementType)\b/;

/** Whether a value of `type` is something React renders: an element, or a union that admits one. */
function isRendered(type: ts.Type, depth = 0): boolean {
  if (ELEMENT_NAMES.has((type.aliasSymbol ?? type.getSymbol())?.name ?? '')) return true;
  return depth < 2 && type.isUnion() && type.types.some((member) => isRendered(member, depth + 1));
}

/**
 * A prop that takes another component, read from the type itself so an alias (`icon: IconType`)
 * counts too: a value React renders is an `element`; a function or class that produces one (a
 * component type, a render prop) is a `component`. The written text decides when React's types
 * are not installed next to the library.
 */
function slotOf(checker: ts.TypeChecker, type: ts.Type, written: string): PropManifest['slot'] {
  const members = type.isUnion() ? type.types : [type];
  const produces = (member: ts.Type) =>
    member.getCallSignatures().some((signature) => {
      const returned = signature.getReturnType();
      return isRendered(returned) || NODE_TYPE.test(checker.typeToString(returned));
    }) ||
    member
      .getConstructSignatures()
      .some((signature) => signature.getReturnType().getProperty('render') !== undefined);
  if (members.some(produces) || COMPONENT_TYPE.test(written)) return 'component';
  if (NODE_TYPE.test(written)) return written.includes('=>') ? 'component' : 'element';
  return isRendered(type) ? 'element' : undefined;
}

const EMPTY_DEFAULTS = new Map<string, Literal>();

function isBuiltinObject(program: ts.Program, type: ts.Type): boolean {
  const symbol = type.getSymbol();
  if (!symbol?.declarations?.length) return false;
  return symbol.declarations.every((decl) =>
    program.isSourceFileDefaultLibrary(decl.getSourceFile()),
  );
}

function isPlainObjectType(checker: ts.TypeChecker, type: ts.Type): boolean {
  return (
    Boolean(type.flags & ts.TypeFlags.Object || type.isIntersection()) &&
    !checker.isArrayType(type) &&
    !checker.isTupleType(type) &&
    type.getCallSignatures().length === 0
  );
}

function extractObjectFields(
  program: ts.Program,
  checker: ts.TypeChecker,
  type: ts.Type,
  depth: number,
  seen: ReadonlySet<ts.Type>,
): PropManifest[] {
  if (depth >= MAX_OBJECT_DEPTH || seen.has(type) || isBuiltinObject(program, type)) return [];
  const props = checker
    .getPropertiesOfType(type)
    .filter((prop) => !SKIPPED_PROPS.has(prop.name) && !prop.name.startsWith('__'));
  if (props.length === 0 || props.length > MAX_OBJECT_FIELDS) return [];
  const nextSeen = new Set(seen);
  nextSeen.add(type);
  return props
    .map((prop) => propManifest(program, checker, prop, EMPTY_DEFAULTS, depth + 1, nextSeen))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Merges properties of a union of object shapes (e.g. discriminated unions like `LabelIconState`). */
function extractUnionObjectFields(
  program: ts.Program,
  checker: ts.TypeChecker,
  members: readonly ts.Type[],
  depth: number,
  seen: ReadonlySet<ts.Type>,
): PropManifest[] {
  if (depth >= MAX_OBJECT_DEPTH) return [];
  const byName = new Map<string, { members: PropManifest[]; count: number }>();
  for (const member of members) {
    for (const field of extractObjectFields(program, checker, member, depth, seen)) {
      const entry = byName.get(field.name) ?? { members: [], count: 0 };
      entry.members.push(field);
      entry.count += 1;
      byName.set(field.name, entry);
    }
  }
  const merged: PropManifest[] = [];
  for (const [name, entry] of byName) {
    const optional = entry.count < members.length || entry.members.some((m) => m.optional);
    const first = entry.members[0]!;
    if (entry.members.every((m) => m.kind === 'enum' && m.options)) {
      const options = [...new Set(entry.members.flatMap((m) => m.options ?? []))];
      merged.push({
        name,
        type: [...new Set(entry.members.map((m) => m.type))].join(' | '),
        kind: 'enum',
        options,
        optional,
        origin: 'extracted',
      });
    } else {
      merged.push({ ...first, optional });
    }
  }
  return merged.sort((a, b) => a.name.localeCompare(b.name));
}

function classify(
  program: ts.Program,
  checker: ts.TypeChecker,
  type: ts.Type,
  written: string,
  depth = 0,
  seen: ReadonlySet<ts.Type> = new Set(),
): {
  kind: PropManifest['kind'];
  options?: (string | number)[];
  fields?: PropManifest[];
  item?: PropItemManifest;
} {
  if (NODE_TYPE.test(written)) return { kind: 'node' };
  if (type.flags & ts.TypeFlags.BooleanLike) return { kind: 'boolean' };
  if (type.isUnion()) {
    const members = type.types.filter(
      (member) =>
        !(member.flags & (ts.TypeFlags.Never | ts.TypeFlags.Undefined | ts.TypeFlags.Null)),
    );
    if (members.length > 0 && members.every((member) => member.flags & ts.TypeFlags.BooleanLike))
      return { kind: 'boolean' };
    if (
      members.length > 0 &&
      members.every((member) => member.isStringLiteral() || member.isNumberLiteral())
    ) {
      return {
        kind: 'enum',
        options: members.map((member) => (member as ts.LiteralType).value as string | number),
      };
    }
    const isStringMember = (member: ts.Type): boolean =>
      Boolean(member.flags & ts.TypeFlags.StringLike) ||
      (member.isIntersection() &&
        member.types.some((part) => Boolean(part.flags & ts.TypeFlags.StringLike)));
    if (members.length > 0 && members.every(isStringMember)) {
      return { kind: 'string' };
    }
    const isNumberMember = (member: ts.Type): boolean =>
      Boolean(member.flags & ts.TypeFlags.NumberLike) ||
      (member.isIntersection() &&
        member.types.some((part) => Boolean(part.flags & ts.TypeFlags.NumberLike)));
    if (members.length > 0 && members.every(isNumberMember)) {
      return { kind: 'number' };
    }
    if (
      members.length > 0 &&
      members.every((member) => checker.isArrayType(member) || checker.isTupleType(member))
    ) {
      return classify(program, checker, members[0]!, written, depth, seen);
    }
    if (
      !OPAQUE_OBJECT_TYPE.test(written) &&
      members.length > 0 &&
      members.every((member) => isPlainObjectType(checker, member))
    ) {
      const fields = extractUnionObjectFields(program, checker, members, depth, seen);
      return fields.length > 0 ? { kind: 'object', fields } : { kind: 'object' };
    }
  }
  if (type.isStringLiteral() || type.isNumberLiteral()) {
    return { kind: 'enum', options: [type.value as string | number] };
  }
  if (type.flags & ts.TypeFlags.StringLike) return { kind: 'string' };
  if (type.flags & ts.TypeFlags.NumberLike) return { kind: 'number' };
  if (checker.isArrayType(type) || checker.isTupleType(type)) {
    const element =
      checker.getTypeArguments(type as ts.TypeReference)[0] ?? type.getNumberIndexType();
    if (element && depth < MAX_OBJECT_DEPTH && !seen.has(type)) {
      const nextSeen = new Set(seen);
      nextSeen.add(type);
      const elementType = checker.getNonNullableType(element);
      const elementWritten = checker.typeToString(
        elementType,
        undefined,
        ts.TypeFormatFlags.NoTruncation,
      );
      const classified = classify(
        program,
        checker,
        elementType,
        elementWritten,
        depth + 1,
        nextSeen,
      );
      return {
        kind: 'array',
        item: {
          type: elementWritten,
          kind: classified.kind,
          ...(classified.options ? { options: classified.options } : {}),
          ...(classified.fields && classified.fields.length > 0
            ? { fields: classified.fields }
            : {}),
          ...(classified.item ? { item: classified.item } : {}),
        },
      };
    }
    return { kind: 'array' };
  }
  if (type.getCallSignatures().length > 0) return { kind: 'function' };
  if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return { kind: 'unknown' };
  if (type.flags & ts.TypeFlags.Object || type.isIntersection()) {
    if (!OPAQUE_OBJECT_TYPE.test(written)) {
      const fields = extractObjectFields(program, checker, type, depth, seen);
      if (fields.length > 0) return { kind: 'object', fields };
    }
    return { kind: 'object' };
  }
  return { kind: 'unknown' };
}

type Literal = string | number | boolean | null;

/** Defaults written as `({ variant = 'primary' }) => …` in the component's own parameters. */
function defaultsOf(declaration: ts.Declaration): Map<string, Literal> {
  const defaults = new Map<string, Literal>();
  const fn = functionOf(declaration);
  const pattern = fn?.parameters[0]?.name;
  if (!pattern || !ts.isObjectBindingPattern(pattern)) return defaults;
  for (const element of pattern.elements) {
    const key = element.propertyName ?? element.name;
    if (!ts.isIdentifier(key) || !element.initializer) continue;
    const value = literalOf(element.initializer);
    if (value !== undefined) defaults.set(key.text, value);
  }
  return defaults;
}

function functionOf(declaration: ts.Declaration): ts.SignatureDeclaration | undefined {
  if (ts.isFunctionDeclaration(declaration)) return declaration;
  if (!ts.isVariableDeclaration(declaration) || !declaration.initializer) return undefined;
  let expression: ts.Expression = declaration.initializer;
  // memo(fn), forwardRef(fn) and nested wrappers.
  while (ts.isCallExpression(expression) && expression.arguments[0]) {
    expression = expression.arguments[0];
  }
  return ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)
    ? expression
    : undefined;
}

function literalOf(node: ts.Expression): Literal | undefined {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(node.operand)
  ) {
    return -Number(node.operand.text);
  }
  return undefined;
}

/** Suggested category: the folder that holds the component, unless it is a generic one. */
function categoryOf(declaration: ts.Declaration, root: string): string | undefined {
  const file = declaration.getSourceFile().fileName;
  if (!isInside(root, file)) return undefined;
  const folders = path.relative(root, path.dirname(file)).split(path.sep).filter(Boolean);
  const folder = [...folders]
    .reverse()
    .find((segment) => !GENERIC_FOLDERS.has(segment.toLowerCase()));
  if (!folder) return undefined;
  return folder
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}
