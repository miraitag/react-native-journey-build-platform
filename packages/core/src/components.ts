import type { Draft } from 'immer';
import type { JourneyComponent, RnjbDocument, Screen } from './entities.ts';
import { RnjbError } from './errors.ts';

/** What commands edit: a screen, or a component (a screen without `states`). */
export type NodeOwner = Omit<Screen, 'states'>;

export const statesOf = (owner: Draft<Screen | JourneyComponent>): Draft<Screen>['states'] =>
  'states' in owner ? owner.states : [];

/** The screen or component with this id; a component is a screen without `states`. */
export function ownerOf(draft: Draft<RnjbDocument>, id: string): Draft<Screen | JourneyComponent> {
  const owner =
    draft.screens.find((screen) => screen.id === id) ??
    draft.components?.find((component) => component.id === id);
  if (!owner) throw new RnjbError('RNJB-602', { screenId: id });
  return owner;
}

export const instancesOf = (
  doc: RnjbDocument,
  componentId: string,
): { screenId: string; nodeId: string }[] =>
  doc.screens.flatMap((screen) =>
    Object.values(screen.nodes).flatMap((node) =>
      node.kind === 'component' && node.instanceOf === componentId
        ? [{ screenId: screen.id, nodeId: node.id }]
        : [],
    ),
  );
