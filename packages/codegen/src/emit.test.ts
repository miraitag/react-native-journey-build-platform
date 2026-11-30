import {
  applyBasicJourney,
  createDocument,
  type CommandContext,
  type ComponentNode,
  type JourneyComponent,
  type PropValue,
  type RnjbDocument,
  type Screen,
} from '@rnjb/core';
import type { LibraryPack } from '@rnjb/pack-schema';
import { defaultProfile } from '@rnjb/profiles';
import { describe, expect, it } from 'vitest';
import { emitProject } from './emit.ts';

let counter = 0;
const ctx: CommandContext = {
  ids: { next: () => `id${++counter}` },
  clock: { now: () => '2026-01-01T00:00:00.000Z' },
};

const doc: RnjbDocument = applyBasicJourney(
  createDocument(
    {
      kind: 'journey',
      name: 'Pagos',
      slug: 'pagos',
      profile: { id: 'feature-library', version: '1.0.0' },
      libraries: [],
      platformVersion: '0.0.0-test',
      formatVersion: 1,
    },
    ctx.clock,
  ),
  { screenNames: ['Inicio', 'Detalle', 'Resultado'], initialStates: ['loading', 'success'] },
  ctx,
);

describe('emitProject', () => {
  it('generates the default profile layout for every screen', () => {
    const { files, missing } = emitProject(doc, defaultProfile);
    expect(missing).toEqual([]);
    const paths = Object.keys(files);
    expect(paths).toContain('src/public/index.ts');
    expect(paths).toContain('src/core/domain/result/result.ts');
    expect(paths).toContain('package.json');
    expect(paths.some((path) => path.endsWith('.screen.tsx'))).toBe(true);
    expect(paths.some((path) => path.endsWith('.view-model.ts'))).toBe(true);
    expect(paths.some((path) => path.endsWith('.ui-state.ts'))).toBe(true);
    // Public API (skills public-api rule): root barrel, feature component and its props only.
    expect(files['src/index.tsx']).toBe("export * from './public';\n");
    expect(files['src/public/index.ts']).toContain('export { Pagos }');
    expect(files['src/public/index.ts']).not.toContain('../private');
    expect(files['src/public/Pagos.tsx']).toContain('<PagosNavigator />');
  });

  it('is deterministic', () => {
    expect(emitProject(doc, defaultProfile).files).toEqual(emitProject(doc, defaultProfile).files);
  });

  it('lists components without a library instead of emitting them', () => {
    const screen = doc.screens[0];
    const root = screen?.nodes[screen.rootId];
    if (!screen || root?.kind !== 'component') return;
    const broken: RnjbDocument = {
      ...doc,
      screens: [
        {
          ...screen,
          nodes: {
            ...screen.nodes,
            [screen.rootId]: { ...root, ref: { ...root.ref, package: '' } },
          },
        },
        ...doc.screens.slice(1),
      ],
    };
    expect(emitProject(broken, defaultProfile).missing).toHaveLength(1);
  });

  it('emits props, forms, hooks and gateways', () => {
    const screen = doc.screens[0];
    const root = screen?.nodes[screen.rootId];
    if (!screen || root?.kind !== 'component') throw new Error('expected a component root');
    const rich: RnjbDocument = {
      ...doc,
      strings: { 'login.required': 'Obligatorio', title: 'Hola' },
      forms: [
        {
          id: 'f1',
          screenId: screen.id,
          name: 'Login',
          dynamic: false,
          fields: [
            {
              id: 'x',
              name: 'email',
              type: 'email',
              required: true,
              messages: { required: 'login.required' },
            },
          ],
        },
      ],
      data: {
        models: [{ id: 'm', name: 'User', fields: [{ name: 'id', type: 'string' }] }],
        gateways: [{ id: 'g', name: 'getUser', output: 'User', httpMethod: 'GET', path: '/user' }],
        blocks: [],
      },
      screens: [
        {
          ...screen,
          logic: {
            blocks: [],
            hooks: [
              {
                id: 'h',
                hook: 'useQuery',
                library: '@tanstack/react-query',
                version: '5',
                bindings: {},
                dependencies: [],
              },
              {
                id: 'h2',
                hook: 'useQuery',
                library: '@tanstack/react-query',
                version: '5',
                bindings: {},
                dependencies: [],
              },
              {
                id: 'h3',
                hook: 'useQuery',
                library: '@tanstack/react-query',
                version: '5',
                bindings: {},
                dependencies: ['h2'],
                body: { language: 'ts', source: 'refresh();', imports: [] },
              },
            ],
          },
          nodes: {
            ...screen.nodes,
            [screen.rootId]: {
              ...root,
              props: {
                title: { type: 'string', key: 'title' },
                onPress: { type: 'binding', source: 'handler', path: 'submit' },
                label: { type: 'binding', source: 'form', path: 'email' },
              },
              spacing: { padding: { left: { type: 'literal', value: 8 } } },
            },
          },
        },
        ...doc.screens.slice(1),
      ],
    };
    const { files } = emitProject(rich, defaultProfile);
    const text = (suffix: string): string =>
      Object.entries(files).find(([path]) => path.endsWith(suffix))?.[1] ?? '';
    expect(text('.screen.tsx')).toContain('title={strings.title}');
    expect(text('.screen.tsx')).toContain('onPress={submit}');
    expect(text('.screen.tsx')).toContain('paddingLeft: 8');
    expect(text('.screen.tsx')).toContain('StyleSheet.create');
    expect(text('.screen.tsx')).not.toContain('style={{');
    expect(text('inicio.schema.ts')).toContain('createYupSchema<');
    expect(text('inicio.schema.ts')).toContain('yup.string().email().required(strings');
    expect(text('.screen.tsx')).toContain('useForm<');
    expect(text('.screen.tsx')).toContain("import { useQuery } from '@tanstack/react-query'");
    expect(text('.screen.tsx')).toContain('const queryResult2 = useQuery();');
    expect(text('.screen.tsx')).toContain('}, [queryResult2]);');
    expect(files['src/private/domain/model/user.domain-model.ts']).toContain(
      'interface UserDomainModel',
    );
    expect(files['src/private/data/gateway/pagos.gateway.impl.ts']).toContain('Result.success(');
    expect(files['src/private/domain/gateway/pagos.gateway.ts']).toContain(
      'Promise<Result<UserDomainModel, ServiceError>>',
    );
  });
});

describe('screen wiring', () => {
  it('reads hook results, binds form controls and shows expression text', () => {
    const screen = doc.screens[0];
    const root = screen?.nodes[screen.rootId];
    if (!screen || root?.kind !== 'component') throw new Error('expected a component root');
    const leaf = (id: string, component: string, props: Record<string, PropValue>) => ({
      id,
      kind: 'component' as const,
      ref: { package: 'react-native', component, version: '*' },
      props,
      children: [],
      layout: {},
      spacing: {},
    });
    const wired: RnjbDocument = {
      ...doc,
      forms: [
        {
          id: 'f',
          screenId: screen.id,
          name: 'Login',
          dynamic: false,
          fields: [
            { id: 'e', name: 'email', type: 'email', required: true, messages: {}, nodeId: 'in' },
            {
              id: 't',
              name: 'terms',
              type: 'boolean',
              required: false,
              messages: {},
              nodeId: 'ok',
            },
          ],
        },
      ],
      screens: [
        {
          ...screen,
          nodes: {
            ...screen.nodes,
            [screen.rootId]: { ...root, children: ['w', 'in', 'ok', 'echo'] },
            w: leaf('w', 'Text', {
              children: { type: 'expression', code: 'windowdimensionsResult.width' },
            }),
            in: leaf('in', 'TextInput', { placeholder: { type: 'literal', value: 'Email' } }),
            ok: leaf('ok', 'Switch', {}),
            echo: leaf('echo', 'Text', {
              children: { type: 'binding', source: 'form', path: 'email' },
              onPress: { type: 'binding', source: 'handler', path: 'load' },
            }),
          },
          logic: {
            blocks: [],
            hooks: [
              {
                id: 'h',
                hook: 'useWindowDimensions',
                library: 'react-native',
                version: '*',
                bindings: {},
                dependencies: [],
              },
              {
                id: 'count',
                hook: 'useState',
                name: 'count',
                library: 'react',
                version: '*',
                bindings: { initial: '0' },
                dependencies: [],
              },
              {
                id: 'fx',
                hook: 'useEffect',
                library: 'react',
                version: '*',
                bindings: {},
                dependencies: ['h'],
              },
            ],
          },
        },
        ...doc.screens.slice(1),
      ],
    };
    const { files } = emitProject(wired, defaultProfile);
    const screenFile =
      Object.entries(files).find(([path]) => path.endsWith('inicio.screen.tsx'))?.[1] ?? '';
    // The form and the hooks are built in the screen; the view model only gives its actions.
    expect(screenFile).toContain('  const { load } = useInicioScreenViewModel();');
    expect(screenFile).toMatch(/const form = useForm<\w+FormFields>\(\{/);
    expect(screenFile).toContain('<Text>{windowdimensionsResult.width}</Text>');
    expect(screenFile).toContain("import { Controller, useForm } from 'react-hook-form';");
    expect(screenFile).toContain("name='email'");
    expect(screenFile).toContain(
      '<TextInput onBlur={field.onBlur} onChangeText={field.onChange} placeholder="Email" value={field.value} />',
    );
    expect(screenFile).toContain('<Switch onValueChange={field.onChange} value={field.value} />');
    expect(screenFile).toContain("children={form.watch('email')}");
    const viewModel =
      Object.entries(files).find(([path]) => path.endsWith('inicio.view-model.ts'))?.[1] ?? '';
    // An effect with no code yet is still an effect, never a value.
    expect(screenFile).toContain('useEffect(() => {}, [windowdimensionsResult]);');
    expect(screenFile).not.toContain('effectResult');
    // A state hook reads as it is written by hand.
    expect(screenFile).toContain('const [count, setCount] = useState(0);');
    expect(viewModel).not.toContain('useState(0)');
    expect(viewModel).not.toContain('useForm');
    expect(viewModel).not.toMatch(/return \{[^}]*\bform\b/);

    // A pack's `formBinding` names the props a control takes its field through.
    const libraries = [
      {
        package: 'react-native',
        components: [
          {
            name: 'TextInput',
            formBinding: { value: 'text', onChange: 'onTextChange', error: 'errorText' },
          },
        ],
      },
    ] as unknown as LibraryPack[];
    const custom =
      Object.entries(emitProject(wired, defaultProfile, { libraries }).files).find(([path]) =>
        path.endsWith('inicio.screen.tsx'),
      )?.[1] ?? '';
    expect(custom).toContain('render={({ field, fieldState }) => (');
    expect(custom).toContain(
      '<TextInput errorText={fieldState.error?.message} onTextChange={field.onChange} placeholder="Email" text={field.value} />',
    );

    const withHooks = (logic: Partial<RnjbDocument['screens'][number]['logic']>) => {
      const first = wired.screens[0] as RnjbDocument['screens'][number];
      const doc2 = {
        ...wired,
        screens: [{ ...first, logic: { ...first.logic, ...logic } }, ...wired.screens.slice(1)],
      };
      const out = emitProject(doc2, defaultProfile).files;
      const pick = (end: string) =>
        Object.entries(out).find(([path]) => path.endsWith(end))?.[1] ?? '';
      return { screen: pick('inicio.screen.tsx'), vm: pick('inicio.view-model.ts') };
    };
    const hookBase = { library: 'react', version: '*', dependencies: [] };
    // screen hooks read what they need from the view model.
    const read = withHooks({
      hooks: [
        {
          ...hookBase,
          id: 'fx',
          hook: 'useEffect',
          bindings: {},
          body: { language: 'ts', source: 'load();', imports: [] },
        },
        {
          ...hookBase,
          id: 'm',
          hook: 'useMemo',
          bindings: { factory: '() => uiState.status', deps: '[uiState]' },
        },
      ],
    }).screen;
    expect(read).toMatch(/const \{ load, uiState \} = use\w+ScreenViewModel\(\);/);
    expect(read.indexOf('ScreenViewModel()')).toBeLessThan(read.indexOf('useMemo('));
    // logic blocks travel with the hooks.
    const blocked = withHooks({
      blocks: [{ language: 'ts', source: 'function track() {}', imports: [] }],
      hooks: [
        {
          ...hookBase,
          id: 'fx',
          hook: 'useEffect',
          bindings: {},
          body: { language: 'ts', source: 'track();', imports: [] },
        },
      ],
    });
    expect(blocked.screen).toContain('function track() {}');
    expect(blocked.vm).not.toContain('function track() {}');

    // Without the form, a prop still bound to one of its fields cannot be exported.
    expect(emitProject({ ...wired, forms: [] }, defaultProfile).missing).toEqual([
      { kind: 'form', screen: 'Inicio', name: 'form.watch' },
    ]);
  });
});

describe('navigation and actions', () => {
  const withPress = (path: string, params = false) => {
    const doc0 = params
      ? {
          ...doc,
          connections: doc.connections.map((c) => ({
            ...c,
            params: [{ name: 'id', type: 'string' }],
          })),
        }
      : doc;
    const first = doc0.screens[0] as RnjbDocument['screens'][number];
    const root = first.nodes[first.rootId] as Extract<
      RnjbDocument['screens'][number]['nodes'][string],
      { kind: 'component' }
    >;
    const edited = {
      ...doc0,
      screens: [
        {
          ...first,
          logic: {
            ...first.logic,
            hooks: [
              {
                id: 'fx',
                hook: 'useEffect',
                library: 'react',
                version: '*',
                bindings: {},
                dependencies: [],
                body: { language: 'ts' as const, source: 'goToDetalle();', imports: [] },
              },
            ],
          },
          nodes: {
            ...first.nodes,
            [first.rootId]: {
              ...root,
              props: { onPress: { type: 'binding', source: 'handler', path } },
            },
          },
        },
        // The detail screen reads the route params, so it declares them.
        ...doc0.screens.slice(1).map((other) => {
          const node = other.nodes[other.rootId];
          return params && node?.kind === 'component'
            ? {
                ...other,
                nodes: {
                  ...other.nodes,
                  [other.rootId]: {
                    ...node,
                    props: { id: { type: 'binding', source: 'param', path: 'id' } },
                  },
                },
              }
            : other;
        }),
      ],
    } as RnjbDocument;
    const out = emitProject(edited, defaultProfile).files;
    const pick = (end: string) => Object.entries(out).find(([p]) => p.endsWith(end))?.[1] ?? '';
    return {
      viewModel: pick('inicio.view-model.ts'),
      screenFile: pick('inicio.screen.tsx'),
      detail: pick('detalle.screen.tsx'),
    };
  };

  it('navigation lives only in the screen', () => {
    const { viewModel, screenFile } = withPress('goToDetalle');
    expect(viewModel).not.toContain('@react-navigation');
    expect(viewModel).not.toContain('goToDetalle');
    expect(screenFile).toContain('const navigation = useNavigation<NativeStackNavigationProp<');
    expect(screenFile).toContain("const goToDetalle = () => navigation.navigate('Detalle');");
    expect(screenFile).toContain('onPress={goToDetalle}');
    expect(screenFile.indexOf('const goToDetalle')).toBeLessThan(screenFile.indexOf('useEffect('));
  });

  it('routes with params are typed in the screen', () => {
    const { screenFile, detail } = withPress('goToDetalle', true);
    expect(screenFile).toContain('const goToDetalle = (nextParams: RouteProp<');
    expect(screenFile).toContain("navigation.navigate('Detalle', nextParams);");
    expect(detail).toContain('const { params: routeParams } = useRoute<');
  });

  it('declares navigation and the route params only when the screen reads them', () => {
    const files = emitProject(doc, defaultProfile).files;
    for (const [path, text] of Object.entries(files).filter(([p]) => p.endsWith('.screen.tsx'))) {
      expect(text, path).not.toMatch(/useNavigation|const navigation|const goTo|useRoute|useForm/);
    }
    // The hook body calls `goToDetalle()`, so the screen declares it, and `navigation` with it.
    const called = withPress('submit').screenFile;
    expect(called).toContain('const goToDetalle = () => navigation.navigate');
  });

  it('keeps a handler path that is not an identifier out of the view model', () => {
    const edited = {
      ...doc,
      screens: doc.screens.map((screen, index) => {
        const root = screen.nodes[screen.rootId];
        return index === 0 && root?.kind === 'component'
          ? {
              ...screen,
              nodes: {
                ...screen.nodes,
                [screen.rootId]: {
                  ...root,
                  props: { onPress: { type: 'binding', source: 'handler', path: 'on-press' } },
                },
              },
            }
          : screen;
      }),
    } as RnjbDocument;
    const { files, missing } = emitProject(edited, defaultProfile);
    expect(missing).toEqual([{ kind: 'handler', screen: 'Inicio', name: 'on-press' }]);
    expect(
      Object.entries(files).find(([p]) => p.endsWith('inicio.view-model.ts'))?.[1],
    ).not.toContain('on-press');
  });

  it('reads `handlers.load()` of an older journey as the action `load`', () => {
    const first = doc.screens[0] as RnjbDocument['screens'][number];
    const old = {
      ...doc,
      screens: [
        {
          ...first,
          logic: {
            blocks: [],
            hooks: [
              {
                id: 'fx',
                hook: 'useEffect',
                library: 'react',
                version: '*',
                bindings: {},
                dependencies: [],
                body: { language: 'ts' as const, source: 'handlers.load();', imports: [] },
              },
            ],
          },
        },
        ...doc.screens.slice(1),
      ],
    } as RnjbDocument;
    const { files } = emitProject(old, defaultProfile);
    const pick = (end: string) => Object.entries(files).find(([p]) => p.endsWith(end))?.[1] ?? '';
    expect(pick('inicio.screen.tsx')).toContain('const { load } = useInicioScreenViewModel();');
    expect(pick('inicio.screen.tsx')).toContain('    load();');
    expect(pick('inicio.screen.tsx')).not.toContain('handlers');
    expect(pick('inicio.view-model.ts')).toContain('const load = () => undefined;');
  });

  it('view model actions are returned one by one', () => {
    const { viewModel, screenFile } = withPress('onConfirm');
    expect(viewModel).not.toContain('const handlers');
    expect(viewModel).toMatch(/return \{[^}]*\bonConfirm\b[^}]*\}/);
    expect(screenFile).toMatch(/const \{[^}]*\bonConfirm\b[^}]*\} = useInicioScreenViewModel\(\);/);
    expect(screenFile).toContain('onPress={onConfirm}');
  });
});

describe('journey components', () => {
  const view = (id: string, extra: Partial<ComponentNode> = {}): ComponentNode => ({
    id,
    kind: 'component',
    ref: { package: 'react-native', component: 'View', version: '*' },
    props: {},
    children: [],
    layout: {},
    spacing: {},
    ...extra,
  });
  const text = (id: string, props: ComponentNode['props']): ComponentNode =>
    view(id, { ref: { package: 'react-native', component: 'Text', version: '*' }, props });
  const lit = (value: string) => ({ type: 'literal' as const, value });

  const withComponent = (instances: string[], extra: Partial<JourneyComponent> = {}) => {
    const [first, second] = doc.screens;
    if (!first || !second) throw new Error('expected screens');
    const screenWith = (screen: Screen, instance: ComponentNode | undefined): Screen =>
      instance
        ? {
            ...screen,
            nodes: {
              ...screen.nodes,
              [instance.id]: instance,
              [screen.rootId]: {
                ...(screen.nodes[screen.rootId] as ComponentNode),
                children: [instance.id],
              },
            },
          }
        : screen;
    const instance = (id: string, props: ComponentNode['props']) =>
      view(id, { instanceOf: 'c1', props });
    const result: RnjbDocument = {
      ...doc,
      screens: [
        screenWith(
          first,
          instances.includes('a')
            ? instance('ia', {
                title: lit('Hola'),
                onPress: { type: 'binding', source: 'handler', path: 'goToDetalle' },
              })
            : undefined,
        ),
        screenWith(
          second,
          instances.includes('b') ? instance('ib', { title: lit('Otro') }) : undefined,
        ),
        ...doc.screens.slice(2),
      ],
      components: [
        {
          id: 'c1',
          name: 'OfferCard',
          rootId: 'r',
          nodes: {
            r: view('r', { children: ['t'] }),
            t: text('t', {
              children: { type: 'binding', source: 'prop', path: 'title' },
              onPress: { type: 'binding', source: 'prop', path: 'onPress' },
            }),
          },
          logic: {
            hooks: [
              {
                id: 'h',
                hook: 'useState',
                name: 'open',
                library: 'react',
                version: '*',
                bindings: { initial: 'false' },
                dependencies: [],
              },
            ],
            blocks: [],
          },
          props: [
            { name: 'title', type: 'string' },
            { name: 'onPress', type: 'function' },
          ],
          ...extra,
        },
      ],
    };
    return result;
  };
  const read = (files: Record<string, string>, path: string | undefined) =>
    files[path as string] ?? '';

  it('writes a component used by one screen next to that screen', () => {
    const result = emitProject(withComponent(['a']), defaultProfile);
    const where = result.componentFiles['c1'];
    const first = withComponent(['a']).screens[0] as Screen;
    expect(result.missing).toEqual([]);
    expect(where?.component).toBe(
      'src/private/presentation/screens/inicio/components/offer-card/offer-card.tsx',
    );
    expect(where?.props).toBe(
      'src/private/presentation/screens/inicio/components/offer-card/offer-card.props.ts',
    );
    expect(read(result.files, where?.props)).toContain(
      'export interface OfferCardProps {\n  title?: string;\n  onPress?: () => void;\n}',
    );
    const component = read(result.files, where?.component);
    expect(component).toContain('export const OfferCard = ({ onPress, title }: OfferCardProps) =>');
    expect(component).toContain('{title}');
    const screenFile = read(result.files, result.screenFiles[first.id]?.screen);
    expect(screenFile).toContain("import { OfferCard } from './components/offer-card/offer-card';");
    expect(screenFile).toContain('<OfferCard onPress={goToDetalle} title="Hola" />');
  });

  it('a component used by two screens goes to the shared folder', () => {
    const document = withComponent(['a', 'b']);
    const result = emitProject(document, defaultProfile);
    expect(result.componentFiles['c1']?.component).toBe(
      'src/private/presentation/screens/components/offer-card/offer-card.tsx',
    );
    const second = document.screens[1] as Screen;
    expect(read(result.files, result.screenFiles[second.id]?.screen)).toContain(
      "from '../components/offer-card/offer-card'",
    );
  });

  it('a component keeps its own hooks', () => {
    const document = withComponent(['a']);
    const result = emitProject(document, defaultProfile);
    expect(read(result.files, result.componentFiles['c1']?.component)).toMatch(
      /const \[open, setOpen\] = useState\(false\);[\s\S]*return \(/,
    );
    const first = document.screens[0] as Screen;
    expect(read(result.files, result.screenFiles[first.id]?.screen)).not.toContain(
      'useState(false)',
    );
  });

  it('an instance without a value for a prop omits the attribute', () => {
    const document = withComponent(['b']);
    const result = emitProject(document, defaultProfile);
    const second = document.screens[1] as Screen;
    expect(read(result.files, result.screenFiles[second.id]?.screen)).toContain(
      '<OfferCard title="Otro" />',
    );
  });

  it('wraps an instance that has its own spacing in a View, and only then', () => {
    const document = withComponent(['a', 'b']);
    const [first, second] = document.screens as [Screen, Screen];
    const instance = first.nodes['ia'] as ComponentNode;
    const styled: RnjbDocument = {
      ...document,
      screens: [
        {
          ...first,
          nodes: {
            ...first.nodes,
            ia: { ...instance, spacing: { margin: { top: { type: 'literal', value: 8 } } } },
          },
        },
        second,
        ...document.screens.slice(2),
      ],
    };
    const { files, screenFiles } = emitProject(styled, defaultProfile);
    const one = read(files, screenFiles[first.id]?.screen);
    expect(one).toMatch(/<View style=\{styles\.\w+\}>\s*<OfferCard [^>]*\/>\s*<\/View>/);
    expect(one).toContain('marginTop: 8');
    const two = read(files, screenFiles[second.id]?.screen);
    expect(two).toContain('<OfferCard title="Otro" />');
    // The wrapper is the only difference: the unstyled instance adds no View.
    const views = (code: string) => code.match(/<View\b/g)?.length ?? 0;
    expect(views(one)).toBe(views(two) + 1);
  });

  it('the root padding is written once: the instance adds none of its own', () => {
    const document = withComponent(['a']);
    const component = document.components?.[0] as JourneyComponent;
    const padded: RnjbDocument = {
      ...document,
      components: [
        {
          ...component,
          nodes: {
            ...component.nodes,
            r: view('r', {
              children: ['t'],
              spacing: { padding: { top: { type: 'literal', value: 16 } } },
            }),
          },
        },
      ],
    };
    const result = emitProject(padded, defaultProfile);
    const first = padded.screens[0] as Screen;
    expect(read(result.files, result.screenFiles[first.id]?.screen)).not.toContain('paddingTop');
    const code = read(result.files, result.componentFiles['c1']?.component);
    expect(code.match(/paddingTop: 16/g)).toHaveLength(1);
  });

  it('lists code that reads a hook of the screen instead of emitting a broken component', () => {
    const document = withComponent(['a']);
    const component = document.components?.[0] as JourneyComponent;
    const first = document.screens[0] as Screen;
    const broken: RnjbDocument = {
      ...document,
      screens: [
        {
          ...first,
          logic: {
            ...first.logic,
            hooks: [
              {
                id: 'hc',
                hook: 'useState',
                name: 'cart',
                library: 'react',
                version: '*',
                bindings: { initial: '0' },
                dependencies: [],
              },
            ],
          },
        },
        ...document.screens.slice(1),
      ],
      components: [
        {
          ...component,
          nodes: {
            ...component.nodes,
            r: view('r', { children: ['t', 'k'] }),
            k: {
              id: 'k',
              kind: 'code',
              code: { language: 'tsx', source: 'cart', imports: [] },
              children: [],
            },
          },
        },
      ],
    };
    expect(emitProject(broken, defaultProfile).missing).toEqual([
      { kind: 'component', screen: 'OfferCard', name: 'k' },
    ]);
    // Its own props and hooks are not a screen's: nothing is listed for them.
    expect(emitProject(withComponent(['a']), defaultProfile).missing).toEqual([]);
  });

  it('lists components whose file names collide instead of overwriting one', () => {
    const document = withComponent(['a']);
    const component = document.components?.[0] as JourneyComponent;
    const clash: RnjbDocument = {
      ...document,
      components: [component, { ...component, id: 'c2', name: 'OFferCard' }],
    };
    const first = clash.screens[0] as Screen;
    const root = first.nodes[first.rootId] as ComponentNode;
    clash.screens[0] = {
      ...first,
      nodes: {
        ...first.nodes,
        ic2: { ...(first.nodes['ia'] as ComponentNode), id: 'ic2', instanceOf: 'c2' },
        [first.rootId]: { ...root, children: [...root.children, 'ic2'] },
      },
    };
    const result = emitProject(clash, defaultProfile);
    expect(result.missing.some((entry) => entry.kind === 'component')).toBe(true);
    expect(Object.keys(result.componentFiles)).toEqual(['c1']);
  });

  it('does not export a component without instances', () => {
    const result = emitProject(withComponent([]), defaultProfile);
    expect(result.componentFiles).toEqual({});
    expect(Object.keys(result.files).some((path) => path.includes('offer-card'))).toBe(false);
  });

  it('lists a view-model binding found inside a component instead of emitting it', () => {
    const document = withComponent(['a']);
    const component = document.components?.[0] as JourneyComponent;
    const broken: RnjbDocument = {
      ...document,
      components: [
        {
          ...component,
          nodes: {
            ...component.nodes,
            t: text('t', { children: { type: 'binding', source: 'uiState', path: 'x' } }),
          },
        },
      ],
    };
    expect(emitProject(broken, defaultProfile).missing).toEqual([
      { kind: 'component', screen: 'OfferCard', name: 't' },
    ]);
  });
});

describe('export snapshots per template (§23.4)', () => {
  // The «Journey básico» template as the app creates it, with fixed ids so the files are stable.
  it('Journey básico', () => {
    let next = 0;
    const template = applyBasicJourney(
      createDocument(
        {
          kind: 'journey',
          name: 'Journey básico',
          slug: 'journey-basico',
          profile: { id: 'feature-library', version: '1.0.0' },
          libraries: [],
          platformVersion: '0.0.0-test',
          formatVersion: 1,
        },
        ctx.clock,
      ),
      {
        screenNames: ['Inicio', 'Detalle', 'Resultado'],
        initialStates: defaultProfile.conventions.initialStates,
      },
      { ids: { next: () => `t${++next}` }, clock: ctx.clock },
    );
    expect(emitProject(template, defaultProfile).files).toMatchSnapshot();
  });
});
