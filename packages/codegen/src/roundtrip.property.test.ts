import fc from 'fast-check';
import {
  applyBasicJourney,
  createDocument,
  type ComponentNode,
  type DocumentNode,
  type PropValue,
  type RnjbDocument,
  type Screen,
  type SpacingValue,
} from '@rnjb/core';
import { defaultProfile } from '@rnjb/profiles';
import { describe, expect, it } from 'vitest';
import { emitProject } from './emit.ts';
import { parseProject } from './parse.ts';

/** Property (§23.2): `parse(emit(x)) = x` for what the screen codecs carry. */

const ident = fc.stringMatching(/^[a-z][a-zA-Z0-9]{0,8}$/);
const tokenName = fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,8}$/);
const tokenGroup = fc.constantFrom('colors', 'space', 'typography.heading', 'brand-x');

const propValue: fc.Arbitrary<PropValue> = fc.oneof(
  fc.record({
    type: fc.constant('literal' as const),
    value: fc.oneof(fc.string(), fc.integer({ min: -1000, max: 1000 }), fc.boolean()),
  }),
  fc.record({ type: fc.constant('string' as const), key: fc.oneof(ident, fc.constant('a.b')) }),
  fc.record({ type: fc.constant('token' as const), group: tokenGroup, name: tokenName }),
  fc.record({
    type: fc.constant('binding' as const),
    source: fc.constantFrom('uiState' as const, 'form' as const, 'param' as const),
    path: fc.array(ident, { minLength: 1, maxLength: 3 }).map((parts) => parts.join('.')),
  }),
);

const spacingValue: fc.Arbitrary<SpacingValue> = fc.oneof(
  fc.record({ type: fc.constant('literal' as const), value: fc.integer({ min: 0, max: 64 }) }),
  fc.record({ type: fc.constant('token' as const), group: tokenGroup, name: tokenName }),
);

interface Shape {
  component: string;
  props: Record<string, PropValue>;
  layout: ComponentNode['layout'];
  spacing: ComponentNode['spacing'];
  children: Shape[];
  /** Nodes that fill a prop (`icon={<Icon />}`, or `icon={() => <Icon />}` when `component`). */
  slots: { prop: string; component: boolean; node: Shape }[];
}

const SLOT_PROPS = ['icon', 'trailing'];

/** Trees at most `depth` levels deep, so each run stays small (up to 15 nodes). */
const rawShapeAt = (depth: number): fc.Arbitrary<Shape> =>
  fc.record({
    // A ScrollView splits its layout between `style` and `contentContainerStyle`.
    component: fc.constantFrom('Button', 'Text', 'Card', 'ScrollView'),
    props: fc.dictionary(
      ident.filter((name) => name !== 'style' && name !== 'key' && !SLOT_PROPS.includes(name)),
      propValue,
      {
        maxKeys: 4,
      },
    ),
    layout: fc.record(
      {
        flexDirection: fc.constantFrom('row' as const, 'column' as const),
        width: fc.integer({ min: 1, max: 400 }),
        // Sizes relative to the parent and filling it, as the canvas writes them.
        height: fc.integer({ min: 1, max: 100 }).map((value) => `${value}%`),
        flex: fc.constant(1),
        flexGrow: fc.integer({ min: 0, max: 3 }),
        justifyContent: fc.constantFrom(
          'flex-start' as const,
          'center' as const,
          'flex-end' as const,
          'space-between' as const,
          'space-around' as const,
          'space-evenly' as const,
        ),
        alignItems: fc.constantFrom(
          'flex-start' as const,
          'center' as const,
          'flex-end' as const,
          'stretch' as const,
        ),
        alignSelf: fc.constantFrom('auto' as const, 'center' as const, 'stretch' as const),
        flexWrap: fc.constantFrom('wrap' as const, 'nowrap' as const),
      },
      { requiredKeys: [] },
    ),
    spacing: fc.record(
      {
        // An empty `padding` means the same as none, so it is not generated.
        padding: fc
          .record({ left: spacingValue, top: spacingValue }, { requiredKeys: [] })
          .filter((sides) => Object.keys(sides).length > 0),
        gap: spacingValue,
        margin: fc
          .record({ bottom: spacingValue }, { requiredKeys: [] })
          .filter((sides) => Object.keys(sides).length > 0),
      },
      { requiredKeys: [] },
    ),
    children: depth > 0 ? fc.array(shapeAt(depth - 1), { maxLength: 2 }) : fc.constant([]),
    slots:
      depth > 0
        ? fc.uniqueArray(
            fc.record({
              prop: fc.constantFrom(...SLOT_PROPS),
              component: fc.boolean(),
              node: shapeAt(depth - 1),
            }),
            { maxLength: 2, selector: (slot) => slot.prop },
          )
        : fc.constant([]),
  });
/** Leaves may carry text content (`<Text>…</Text>`), any string at all. */
const shapeAt = (depth: number): fc.Arbitrary<Shape> =>
  fc
    .tuple(rawShapeAt(depth), fc.option(fc.string(), { nil: undefined }))
    .map(([node, text]) =>
      text !== undefined && node.children.length === 0
        ? { ...node, props: { ...node.props, children: { type: 'literal', value: text } } }
        : node,
    );
const shape = shapeAt(3);

const base = applyBasicJourney(
  createDocument(
    {
      kind: 'journey',
      name: 'Prop',
      slug: 'prop',
      profile: { id: 'feature-library', version: '1.0.0' },
      libraries: [],
      platformVersion: '0.0.0-test',
      formatVersion: 1,
    },
    { now: () => '2026-01-01T00:00:00.000Z' },
  ),
  { screenNames: ['Inicio', 'Detalle', 'Resultado'], initialStates: ['success'] },
  {
    ids: {
      next: (() => {
        let n = 0;
        return () => `b${++n}`;
      })(),
    },
    clock: { now: () => '' },
  },
);

/** Puts a generated tree under the screen root, with fresh ids. */
function withTree(tree: Shape): RnjbDocument {
  const screen = base.screens[0] as Screen;
  const nodes: Record<string, DocumentNode> = { ...screen.nodes };
  let next = 0;
  const add = (node: Shape, slot?: ComponentNode['slot']): string => {
    const id = `n${++next}`;
    // Slots come first, by prop name: the order the code is written and read back in.
    const slots = [...node.slots].sort((a, b) => a.prop.localeCompare(b.prop));
    nodes[id] = {
      id,
      kind: 'component',
      ...(slot ? { slot } : {}),
      ref: {
        package: node.component === 'ScrollView' ? 'react-native' : '@acme/ui',
        component: node.component,
        version: '1.0.0',
      },
      props: node.props,
      children: [
        ...slots.map((item) =>
          add(item.node, { prop: item.prop, ...(item.component ? { component: true } : {}) }),
        ),
        ...node.children.map((child) => add(child)),
      ],
      layout: node.layout,
      spacing: node.spacing,
    };
    return id;
  };
  const root = nodes[screen.rootId] as ComponentNode;
  nodes[screen.rootId] = {
    ...root,
    ref: { package: '@acme/ui', component: 'Screen', version: '1.0.0' },
    children: [add(tree)],
  };
  return { ...base, screens: [{ ...screen, nodes }] };
}

/** The tree as data, without ids (parse derives its own). */
function shapeOf(screen: Screen, id: string): unknown {
  const node = screen.nodes[id];
  if (node?.kind !== 'component') return node?.kind;
  return {
    component: node.ref.component,
    slot: node.slot,
    props: node.props,
    layout: node.layout,
    spacing: node.spacing,
    children: node.children.map((child) => shapeOf(screen, child)),
  };
}

describe('screen codecs round trip (§23.2)', () => {
  it('parse(emit(x)) keeps components, props, layout and spacing', () => {
    fc.assert(
      fc.property(shape, (tree) => {
        const doc = withTree(tree);
        const parsed = parseProject(emitProject(doc, defaultProfile).files, defaultProfile);
        const original = doc.screens[0] as Screen;
        const back = parsed.project.screens[0] as Screen;
        expect(shapeOf(back, back.rootId)).toEqual(shapeOf(original, original.rootId));
      }),
      {
        numRuns: 150,
        // Text that JSX attributes treat specially, checked on every run.
        examples: ['a &amp; b', '{x}', "it's", 'a"b', 'a\\b', 'two\nlines', ' edge ', '<b>'].map(
          (text): [Shape] => [
            {
              component: 'Text',
              props: { label: { type: 'literal', value: text } },
              layout: {},
              spacing: {},
              children: [],
              slots: [],
            },
          ],
        ),
      },
    );
  });

  it('a ScrollView exports the layout of its children as contentContainerStyle', () => {
    const doc = withTree({
      component: 'ScrollView',
      props: {},
      layout: { flex: 1, width: '50%', alignItems: 'center', justifyContent: 'space-between' },
      spacing: {
        padding: { top: { type: 'literal', value: 8 } },
        gap: { type: 'literal', value: 4 },
      },
      children: [],
      slots: [],
    });
    const files = emitProject(doc, defaultProfile).files;
    const screen = Object.entries(files).find(([path]) => path.endsWith('.screen.tsx'))?.[1] ?? '';
    expect(screen).toMatch(
      /<ScrollView contentContainerStyle=\{styles\.\w+Content\} style=\{styles\.\w+\}/,
    );
    // React Native refuses child layout in a ScrollView's own style.
    const own = /scrollView: \{([^}]*)\}/.exec(screen)?.[1] ?? '';
    expect(own).not.toMatch(/alignItems|justifyContent|padding|gap/);
    const back = parseProject(files, defaultProfile).project.screens[0] as Screen;
    expect(shapeOf(back, back.rootId)).toEqual(
      shapeOf(doc.screens[0] as Screen, (doc.screens[0] as Screen).rootId),
    );
  });
});
