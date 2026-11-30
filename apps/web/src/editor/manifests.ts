import type { DocumentNode, NodeSlot } from '@rnjb/core';
import type { ComponentManifest, LibraryPack } from '@rnjb/pack-schema';

interface Found {
  pack: LibraryPack;
  manifest: ComponentManifest;
}

const indexes = new WeakMap<readonly LibraryPack[], Map<string, Found>>();

/**
 * The pack and manifest of a component, from an index built once per list of packs (the store
 * replaces the list when a pack changes). Problems, drops and the inspector ask this for every
 * node; a linear search through hundreds of components each time adds up on a large journey.
 */
export function manifestOf(
  packs: readonly LibraryPack[],
  pkg: string,
  component: string,
): Found | undefined {
  let index = indexes.get(packs);
  if (!index) {
    index = new Map();
    for (const pack of packs)
      for (const manifest of pack.components)
        index.set(`${pack.package}\n${manifest.name}`, { pack, manifest });
    indexes.set(packs, index);
  }
  return index.get(`${pkg}\n${component}`);
}

/** The manifest of the component a node is, when its library has one. */
export const manifestOfNode = (
  packs: readonly LibraryPack[],
  node: DocumentNode | undefined,
): ComponentManifest | undefined =>
  node?.kind === 'component'
    ? manifestOf(packs, node.ref.package, node.ref.component)?.manifest
    : undefined;

/** Version of a library as the catalog has it; `fallback` when it has no pack. */
export const packVersion = (packs: readonly LibraryPack[], pkg: string, fallback = '*'): string =>
  packs.find((pack) => pack.package === pkg)?.packageVersion ?? fallback;

const COMPONENT_TYPE = /\b(ComponentType|FC|FunctionComponent|ElementType)\b/;
const slots = new WeakMap<object, NodeSlot[]>();

/**
 * Props of a component that take another component: a `ReactNode` other than `children` takes an
 * element (`icon={<Icon />}`); a component type or a render prop takes a function
 * (`icon={() => <Icon />}`). Computed once per manifest.
 */
export function slotsOf(manifest: Pick<ComponentManifest, 'props'>): NodeSlot[] {
  const cached = slots.get(manifest);
  if (cached) return cached;
  const found = manifest.props.flatMap((prop): NodeSlot[] => {
    if (prop.name === 'children') return [];
    // The extraction says it; packs extracted before that are read from the written type.
    const slot =
      prop.slot ??
      (prop.type === 'never'
        ? undefined
        : COMPONENT_TYPE.test(prop.type) || (prop.kind === 'node' && prop.type.includes('=>'))
          ? 'component'
          : prop.kind === 'node'
            ? 'element'
            : undefined);
    return slot ? [{ prop: prop.name, ...(slot === 'component' ? { component: true } : {}) }] : [];
  });
  slots.set(manifest, found);
  return found;
}

const NO_SLOTS: NodeSlot[] = [];

/** Slots of the component a node is, as its manifest declares them. */
export function slotsOfNode(packs: readonly LibraryPack[], node: DocumentNode | undefined) {
  const manifest = manifestOfNode(packs, node);
  return manifest ? slotsOf(manifest) : NO_SLOTS;
}
