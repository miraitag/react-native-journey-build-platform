import { useMemo } from 'react';
import { create } from 'zustand';
import { addHook, type Command, type RnjbDocument } from '@rnjb/core';
import type { HookManifest, HooksPack, LibraryPack } from '@rnjb/pack-schema';
import { BUILT_IN_HOOKS } from '@rnjb/profiles';
import { localService } from './local-service.ts';
import { useLibraries } from './library-store.ts';

export const NO_HOOK_PACKS: readonly HooksPack[] = [];

interface HooksState {
  packs: readonly HooksPack[];
  load: () => Promise<void>;
}

export const useHookPacks = create<HooksState>((set) => ({
  packs: NO_HOOK_PACKS,
  load: async () => {
    const { packs } = await localService.listHooksPacks();
    set({ packs });
  },
}));

/** Where a hook definition comes from: a team hooks pack, a library's exports or the built-ins. */
export type HookOrigin = 'pack' | 'library' | 'builtin';
export type HookDefinition = HookManifest & { origin: HookOrigin };

/** Hooks packs first (the team curates them), then each library's exports, then React's own. */
export function mergeHookDefinitions(
  packs: readonly HooksPack[],
  libraries: readonly LibraryPack[],
  builtIn: readonly HookManifest[] = BUILT_IN_HOOKS,
): HookDefinition[] {
  const seen = new Set<string>();
  return [
    ...packs.flatMap((pack) => pack.hooks.map((hook) => ({ ...hook, origin: 'pack' as const }))),
    ...libraries.flatMap((pack) =>
      (pack.hooks ?? []).map((hook) => ({ ...hook, origin: 'library' as const })),
    ),
    ...builtIn.map((hook) => ({ ...hook, origin: 'builtin' as const })),
  ].filter((hook) => {
    const key = `${hook.library}|${hook.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function useHookDefinitions(): readonly HookDefinition[] {
  const packs = useHookPacks((state) => state.packs);
  const libraries = useLibraries((state) => state.packs);
  return useMemo(() => mergeHookDefinitions(packs, libraries), [packs, libraries]);
}

/** Adds `hook` to a screen, pinned to the version of its library the journey declares. */
export const addHookTo = (
  document: RnjbDocument,
  screenId: string,
  hook: HookManifest,
  onCreated?: (hookId: string) => void,
): Command =>
  addHook(
    screenId,
    {
      hook: hook.name,
      library: hook.library,
      version:
        document.libraries.find((library) => library.package === hook.library)?.version ?? '*',
    },
    onCreated,
  );

interface HookFocusState {
  /** A hook just added or picked elsewhere: Logic scrolls to its card and flashes it. */
  id: string | undefined;
  focus: (id: string) => void;
  clear: () => void;
}

export const useHookFocus = create<HookFocusState>((set) => ({
  id: undefined,
  focus: (id) => set({ id }),
  clear: () => set({ id: undefined }),
}));

interface HookOpenState {
  /** Hooks whose editor is open in Logic; kept while the panel is switched away. */
  open: ReadonlySet<string>;
  show: (id: string) => void;
  toggle: (id: string) => void;
}

export const useHookOpen = create<HookOpenState>((set) => ({
  open: new Set(),
  show: (id) => set((state) => ({ open: new Set(state.open).add(id) })),
  toggle: (id) =>
    set((state) => {
      const open = new Set(state.open);
      if (!open.delete(id)) open.add(id);
      return { open };
    }),
}));

interface CodePreviewState {
  /** Open on a screen, and on one hook's line when `hookId` is set. */
  target: { hookId?: string } | undefined;
  show: (hookId?: string) => void;
  close: () => void;
}

export const useCodePreview = create<CodePreviewState>((set) => ({
  target: undefined,
  show: (hookId) => set({ target: hookId ? { hookId } : {} }),
  close: () => set({ target: undefined }),
}));
