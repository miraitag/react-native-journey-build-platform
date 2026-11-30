import { create } from 'zustand';

/** A name the user is asked for before a component command runs. */
export type ComponentRequest =
  | { kind: 'create'; tabId: string; screenId: string; ids: string[]; name: string }
  | { kind: 'rename'; tabId: string; componentId: string; name: string }
  | {
      kind: 'expose';
      tabId: string;
      componentId: string;
      nodeId: string;
      propName: string;
      name: string;
    };

interface ComponentDialogState {
  request: ComponentRequest | undefined;
  ask: (request: ComponentRequest) => void;
  close: () => void;
}

export const useComponentDialog = create<ComponentDialogState>((set) => ({
  request: undefined,
  ask: (request) => set({ request }),
  close: () => set({ request: undefined }),
}));
