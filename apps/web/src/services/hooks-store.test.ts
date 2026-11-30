import { describe, expect, it } from 'vitest';
import type { HookManifest, HooksPack, LibraryPack } from '@rnjb/pack-schema';
import { mergeHookDefinitions } from './hooks-store.ts';

const hook = (name: string, library: string, description?: string): HookManifest => ({
  name,
  importPath: library,
  library,
  signature: `${name}()`,
  isEffect: false,
  allowedLayers: ['presentation'],
  ...(description ? { description } : {}),
});

describe('mergeHookDefinitions', () => {
  it('tags each origin and lets packs, then libraries, override the built-ins', () => {
    const packs = [{ hooks: [hook('useQuery', 'query', 'team')] }] as unknown as HooksPack[];
    const libraries = [
      { hooks: [hook('useQuery', 'query', 'jsdoc'), hook('useCart', '@acme/ui')] },
      { components: [] },
    ] as unknown as LibraryPack[];
    const merged = mergeHookDefinitions(packs, libraries, [
      hook('useCart', '@acme/ui', 'built-in'),
      hook('useState', 'react'),
    ]);
    expect(merged.map((entry) => [entry.name, entry.origin, entry.description])).toEqual([
      ['useQuery', 'pack', 'team'],
      ['useCart', 'library', undefined],
      ['useState', 'builtin', undefined],
    ]);
  });
});
