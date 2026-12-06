import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ComponentManifest } from '@rnjb/pack-schema';
import { componentManifestSchema } from '@rnjb/pack-schema';
import { extractManifest, mergeManifest } from './index.ts';

let root: string;

async function put(file: string, contents: string): Promise<void> {
  const target = path.join(root, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, contents);
}

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'rnjb-extract-'));
  await put(
    'package.json',
    JSON.stringify({ name: '@acme/ui', version: '2.3.1', source: 'src/index.ts' }),
  );
  await put(
    'src/index.ts',
    `export { Button } from './components/button/Button';
export { Card } from './components/card/Card';
export { Badge } from './components/badge/Badge';
export { Legacy } from './components/legacy/Legacy';
export { formatPrice } from './utils';
export { useCart, useCartEffect, type UseLike } from './hooks';
export { THEME } from './theme';
export type { ButtonProps } from './components/button/Button';
`,
  );
  await put(
    'src/components/button/Button.tsx',
    `import type { ReactNode } from 'react';
export interface ButtonProps {
  /** Visual weight. */
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 1 | 2 | 3;
  label: string;
  loading?: boolean;
  count?: number;
  icon?: ReactNode;
  onPress?: () => void;
  style?: { margin: number };
  children?: ReactNode;
}
export function Button({ variant = 'primary', loading = false, size = 2, count = -1 }: ButtonProps) {
  return null;
}
`,
  );
  await put(
    'src/components/card/Card.tsx',
    `export interface CardProps { title: string; elevated?: boolean }
export const Card = memoLike(({ elevated = true }: CardProps) => null);
declare function memoLike<T>(fn: T): T;
`,
  );
  await put(
    'src/hooks.ts',
    `/**
 * Items in the cart and how to change them.
 *
 * @example const cart = useCart('id');
 */
export function useCart(id: string): { items: string[] } {
  return { items: [id] };
}
export const useCartEffect = (effect: () => void): void => effect();
export type UseLike = () => void;
`,
  );
  await put(
    'src/components/badge/Badge.tsx',
    `export const Badge = () => null;
`,
  );
  await put(
    'src/components/legacy/Legacy.tsx',
    `export interface LegacyProps { tone?: 'a' | 'b' }
export class Legacy {
  props!: LegacyProps;
}
`,
  );
  await put(
    'src/utils.ts',
    `export function Format(value: number): string { return String(value); }\nexport function formatPrice(v: number) { return v; }\n`,
  );
  await put('src/theme.ts', `export const THEME = { dark: true };\n`);
});

afterAll(() => rm(root, { recursive: true, force: true }));

describe('extractManifest', () => {
  it('reads package identity and entry', async () => {
    const result = await extractManifest(root);
    expect(result).toMatchObject({
      package: '@acme/ui',
      packageVersion: '2.3.1',
      entry: 'src/index.ts',
    });
  });

  it('lists exported components only, sorted, and validates against the pack schema', async () => {
    const { components } = await extractManifest(root);
    expect(components.map((component) => component.name)).toEqual([
      'Badge',
      'Button',
      'Card',
      'Legacy',
    ]);
    for (const component of components)
      expect(componentManifestSchema.safeParse(component).success).toBe(true);
  });

  it('classifies props, options, optionality and defaults', async () => {
    const button = (await extractManifest(root)).components.find((c) => c.name === 'Button');
    const props = Object.fromEntries((button?.props ?? []).map((prop) => [prop.name, prop]));
    expect(props.variant).toMatchObject({
      kind: 'enum',
      options: ['primary', 'secondary', 'ghost'],
      optional: true,
      default: 'primary',
    });
    expect(props.size).toMatchObject({ kind: 'enum', options: [1, 2, 3], default: 2 });
    expect(props.label).toMatchObject({ kind: 'string', optional: false });
    expect(props.loading).toMatchObject({ kind: 'boolean', default: false });
    expect(props.count).toMatchObject({ kind: 'number', default: -1 });
    expect(props.icon).toMatchObject({ kind: 'node' });
    expect(props.onPress).toMatchObject({ kind: 'function', optional: true });
    expect(props.style).toMatchObject({ kind: 'object' });
    expect(button?.variantProps).toEqual(['size', 'variant']);
    expect(button?.nesting).toEqual({ acceptsChildren: true });
    expect(button?.category).toBe('button');
  });

  it('handles wrapped, prop-less and class components', async () => {
    const byName = Object.fromEntries(
      (await extractManifest(root)).components.map((component) => [component.name, component]),
    );
    expect(byName.Card?.props.find((prop) => prop.name === 'elevated')).toMatchObject({
      kind: 'boolean',
      default: true,
    });
    expect(byName.Badge?.props).toEqual([]);
    expect(byName.Legacy?.props[0]).toMatchObject({ name: 'tone', kind: 'enum' });
  });

  it('is deterministic across runs (cached parse)', async () => {
    expect(await extractManifest(root)).toEqual(await extractManifest(root));
  });

  it('rejects a package name mismatch (RNJB-102) and a missing entry (RNJB-104)', async () => {
    await expect(extractManifest(root, { expectedPackage: '@acme/other' })).rejects.toMatchObject({
      code: 'RNJB-102',
    });
    const empty = await mkdtemp(path.join(os.tmpdir(), 'rnjb-extract-empty-'));
    await writeFile(
      path.join(empty, 'package.json'),
      JSON.stringify({ name: 'x', version: '1.0.0' }),
    );
    await expect(extractManifest(empty)).rejects.toMatchObject({ code: 'RNJB-104' });
    await rm(empty, { recursive: true, force: true });
    await expect(extractManifest(path.join(root, 'nope'))).rejects.toMatchObject({
      code: 'RNJB-101',
    });
  });

  it('refuses an entry that escapes the library folder', async () => {
    const bad = await mkdtemp(path.join(os.tmpdir(), 'rnjb-extract-bad-'));
    await writeFile(
      path.join(bad, 'package.json'),
      JSON.stringify({ name: 'x', version: '1.0.0', source: '../../etc/passwd' }),
    );
    await expect(extractManifest(bad)).rejects.toMatchObject({ code: 'RNJB-403' });
    await rm(bad, { recursive: true, force: true });
  });
});

describe('mergeManifest', () => {
  const prop = (name: string, extra: Partial<ComponentManifest['props'][number]> = {}) => ({
    name,
    type: 'string',
    kind: 'string' as const,
    optional: true,
    origin: 'extracted' as const,
    ...extra,
  });
  const component = (
    name: string,
    props: ComponentManifest['props'],
    extra: Partial<ComponentManifest> = {},
  ): ComponentManifest => ({ name, origin: 'extracted', props, ...extra });

  it('reports added, removed and changed, and keeps curated data', () => {
    const previous = [
      component(
        'Button',
        [prop('label'), prop('old'), prop('tone', { origin: 'curated', kind: 'enum' })],
        {
          formBinding: { value: 'value' },
          editableTextProps: ['label'],
        },
      ),
      component('Gone', [prop('x')]),
      component('Kept', [prop('y')], { origin: 'curated' }),
    ];
    const extracted = [
      component('Button', [
        prop('label', { type: 'number', kind: 'number' }),
        prop('fresh'),
        prop('tone'),
      ]),
      component('New', []),
    ];
    const { components, diff } = mergeManifest(previous, extracted);
    expect(diff.addedComponents).toEqual(['New']);
    expect(diff.removedComponents).toEqual(['Gone', 'Kept']);
    expect(diff.changedComponents).toEqual([
      // `tone` differs from what the library now declares; the curated value is kept.
      {
        name: 'Button',
        addedProps: ['fresh'],
        removedProps: ['old'],
        changedProps: ['label', 'tone'],
      },
    ]);
    expect(components.map((c) => c.name)).toEqual(['Button', 'Kept', 'New']);
    const button = components.find((c) => c.name === 'Button');
    expect(button?.formBinding).toEqual({ value: 'value' });
    expect(button?.editableTextProps).toEqual(['label']);
    expect(button?.props.find((p) => p.name === 'tone')?.origin).toBe('curated');
    expect(button?.props.map((p) => p.name)).toEqual(['fresh', 'label', 'tone']);
  });

  it('a fully curated component is never overwritten', () => {
    const curated = component('Box', [prop('a')], { origin: 'curated' });
    const { components, diff } = mergeManifest(
      [curated],
      [component('Box', [prop('a'), prop('b')])],
    );
    expect(components).toEqual([curated]);
    expect(diff.changedComponents[0]?.addedProps).toEqual(['b']);
  });
});

describe('libraries shaped like react-native (types folder, class components, no @types/react)', () => {
  let rn: string;
  beforeAll(async () => {
    rn = await mkdtemp(path.join(os.tmpdir(), 'rnjb-extract-rn-'));
    const write = async (file: string, contents: string) => {
      await mkdir(path.dirname(path.join(rn, file)), { recursive: true });
      await writeFile(path.join(rn, file), contents);
    };
    // `"types"` names a folder, and `react` types are not installed next to the library.
    await write(
      'package.json',
      JSON.stringify({ name: 'react-native', version: '0.80.3', types: 'types' }),
    );
    await write(
      'types/index.d.ts',
      `export * from '../Libraries/View/View';\nexport * from '../Libraries/Color';\n`,
    );
    await write(
      'Libraries/View/View.d.ts',
      `import type * as React from 'react';
export interface ViewProps { testID?: string; children?: React.ReactNode }
declare class ViewComponent extends React.Component<ViewProps> {}
declare const ViewBase: typeof ViewComponent;
export class View extends ViewBase {}
export declare const RootTagContext: React.Context<number>;
`,
    );
    await write(
      'Libraries/Color.d.ts',
      `export function PlatformColor(...names: string[]): object;\n`,
    );
  });
  afterAll(async () => {
    await rm(rn, { recursive: true, force: true });
  });

  it('finds the entry in the types folder and reads class props through the platform React types', async () => {
    const result = await extractManifest(rn, { expectedPackage: 'react-native' });
    expect(result.entry).toBe('types/index.d.ts');
    expect(result.components.map((component) => component.name)).toEqual(['View']);
    expect(result.components[0]?.props.map((prop) => prop.name).sort()).toEqual([
      'children',
      'testID',
    ]);
  });
});

describe('props that are a union of shapes', () => {
  let lib: string;
  beforeAll(async () => {
    lib = await mkdtemp(path.join(os.tmpdir(), 'rnjb-extract-union-'));
    await mkdir(path.join(lib, 'src'), { recursive: true });
    await writeFile(
      path.join(lib, 'package.json'),
      JSON.stringify({ name: '@acme/icons', version: '1.0.0', source: 'src/index.ts' }),
    );
    await writeFile(
      path.join(lib, 'src/index.ts'),
      "export { Icon } from './Icon';\nexport { Row } from './Row';\n",
    );
    // React's own names, declared here: the temporary library has no node_modules.
    await writeFile(
      path.join(lib, 'src/Row.tsx'),
      `interface ReactElement { type: unknown }
type ReactNode = ReactElement | string | null;
type ComponentType<P> = (props: P) => ReactElement | null;
type IconType = ComponentType<{ size: number }>;
type Slot = ReactNode;
export function Row(props: {
  leading?: Slot;
  trailing?: IconType;
  renderFooter?: (index: number) => ReactNode;
  onPress?: () => void;
  title?: string;
  children?: ReactNode;
}) {
  return null;
}
`,
    );
    await writeFile(
      path.join(lib, 'src/Icon.tsx'),
      `type Nav = { category: 'nav'; name: 'Home' | 'Close'; type?: never };
type Art = { category: 'art'; name: 'Sun'; type: 'filled' | 'outlined' };
export function Icon(props: (Nav | Art) & { size?: number }) {
  return <>{props.name}</>;
}
`,
    );
  });
  afterAll(async () => {
    await rm(lib, { recursive: true, force: true });
  });

  it('records which values go together, so an icon name is offered with its category', async () => {
    const { components } = await extractManifest(lib, { expectedPackage: '@acme/icons' });
    const icon = components[0];
    expect(componentManifestSchema.safeParse(icon).success).toBe(true);
    expect(icon?.combinations).toEqual([
      { category: ['nav'], name: ['Home', 'Close'], type: [] },
      { category: ['art'], name: ['Sun'], type: ['filled', 'outlined'] },
    ]);
  });

  it('finds the props that take a component, through aliases and render functions', async () => {
    const { components } = await extractManifest(lib, { expectedPackage: '@acme/icons' });
    const row = components.find((component) => component.name === 'Row');
    expect(Object.fromEntries(row?.props.map((prop) => [prop.name, prop.slot]) ?? [])).toEqual({
      children: undefined,
      leading: 'element',
      onPress: undefined,
      renderFooter: 'component',
      title: undefined,
      trailing: 'component',
    });
  });

  it('extracts exported hooks with signature, JSDoc and effect flag', async () => {
    const { hooks } = await extractManifest(root);
    expect(hooks).toEqual([
      {
        name: 'useCart',
        importPath: '@acme/ui',
        library: '@acme/ui',
        signature: 'useCart(id: string): { items: string[]; }',
        isEffect: false,
        allowedLayers: ['presentation'],
        description: 'Items in the cart and how to change them.',
      },
      {
        name: 'useCartEffect',
        importPath: '@acme/ui',
        library: '@acme/ui',
        signature: 'useCartEffect(effect: () => void): void',
        isEffect: true,
        allowedLayers: ['presentation'],
      },
    ]);
  });
});

describe('structured object, array and union-of-object props', () => {
  let structured: string;
  beforeAll(async () => {
    structured = await mkdtemp(path.join(os.tmpdir(), 'rnjb-structured-'));
    await writeFile(
      path.join(structured, 'package.json'),
      JSON.stringify({ name: '@acme/chips', version: '1.0.0', source: 'index.tsx' }),
    );
    await writeFile(
      path.join(structured, 'index.tsx'),
      `export interface LabelParams {
  text: string;
  optionalText?: string;
}
export type IconState =
  | { type: 'Disabled' }
  | { type: 'Enabled'; contentDescription: string; onPress?: () => void };
export interface ActionItem {
  id: string;
  active?: boolean;
}
export enum ChipTone {
  Primary = 'primary',
  Secondary = 'secondary',
}
export interface ChoiceChipsProps {
  items: string[];
  labelParams: LabelParams;
  iconState?: IconState;
  actions?: ActionItem[];
  tone?: ChipTone;
  customColor?: 'red' | 'blue' | (string & {});
  tags?: readonly string[];
}
export function ChoiceChips(_props: ChoiceChipsProps) { return null; }
`,
    );
  });
  afterAll(async () => {
    await rm(structured, { recursive: true, force: true });
  });

  it('extracts array item shapes, nested object fields, enums, branded strings and discriminated object unions', async () => {
    const { components } = await extractManifest(structured, { expectedPackage: '@acme/chips' });
    const chips = components[0];
    expect(componentManifestSchema.safeParse(chips).success).toBe(true);
    const props = Object.fromEntries((chips?.props ?? []).map((prop) => [prop.name, prop]));
    expect(props.items).toMatchObject({
      kind: 'array',
      item: { kind: 'string', type: 'string' },
      optional: false,
    });
    expect(props.tags).toMatchObject({
      kind: 'array',
      item: { kind: 'string', type: 'string' },
      optional: true,
    });
    expect(props.tone).toMatchObject({
      kind: 'enum',
      options: ['primary', 'secondary'],
      optional: true,
    });
    expect(props.customColor).toMatchObject({
      kind: 'string',
      optional: true,
    });
    expect(props.labelParams).toMatchObject({
      kind: 'object',
      optional: false,
      fields: [
        { name: 'optionalText', kind: 'string', optional: true },
        { name: 'text', kind: 'string', optional: false },
      ],
    });
    expect(props.iconState).toMatchObject({
      kind: 'object',
      optional: true,
      fields: [
        { name: 'contentDescription', kind: 'string', optional: true },
        { name: 'onPress', kind: 'function', optional: true },
        { name: 'type', kind: 'enum', options: ['Disabled', 'Enabled'], optional: false },
      ],
    });
    expect(props.actions).toMatchObject({
      kind: 'array',
      item: {
        kind: 'object',
        fields: [
          { name: 'active', kind: 'boolean', optional: true },
          { name: 'id', kind: 'string', optional: false },
        ],
      },
    });
  });
});
