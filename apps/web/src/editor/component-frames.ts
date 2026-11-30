import {
  extractFragment,
  instancesOf,
  type JourneyComponent,
  type RnjbDocument,
  type Screen,
  toPascalCase,
} from '@rnjb/core';

const cache = new WeakMap<JourneyComponent, Screen>();

/** A component seen as a screen without states, so the editor treats its frame like a screen. */
export function asScreen(component: JourneyComponent): Screen {
  let screen = cache.get(component);
  if (!screen) {
    screen = { ...component, states: [] };
    cache.set(component, screen);
  }
  return screen;
}

/** The screen or component with this id, as something the editor can show and edit. */
export function screenOrComponent(
  document: RnjbDocument,
  id: string | undefined,
): Screen | undefined {
  const screen = document.screens.find((candidate) => candidate.id === id);
  if (screen) return screen;
  const component = document.components?.find((candidate) => candidate.id === id);
  return component && asScreen(component);
}

/** Components with at least one instance: an unused one has no frame (and is not exported). */
export function usedComponents(
  document: RnjbDocument,
): { component: JourneyComponent; uses: number }[] {
  return (document.components ?? []).flatMap((component) => {
    const uses = instancesOf(document, component.id).length;
    return uses > 0 ? [{ component, uses }] : [];
  });
}

/** PascalCase of a node name, to prefill the name of a new component. */
export const suggestedComponentName = (name: string): string => {
  const base = toPascalCase(name.replace(/[^A-Za-z0-9]+/g, '-'));
  return /^[A-Z]/.test(base) ? base : base ? `Component${base}` : 'Component';
};

/**
 * What Delete removes: the top-most selected nodes of the screen or component, or, with none
 * selected, the screen itself. A component frame is never deleted this way.
 */
export function deletionOf(
  document: RnjbDocument,
  screenId: string | undefined,
  selection: readonly string[],
): { screenId: string; nodeIds: string[]; screen: boolean } | undefined {
  const owner = screenOrComponent(document, screenId);
  if (!owner) return undefined;
  const nodeIds = extractFragment(owner, selection)?.rootIds ?? [];
  const isScreen = document.screens.some((screen) => screen.id === owner.id);
  if (nodeIds.length === 0 && !isScreen) return undefined;
  return { screenId: owner.id, nodeIds, screen: nodeIds.length === 0 };
}
