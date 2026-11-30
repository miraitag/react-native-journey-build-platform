import { create } from 'zustand';
import type { DraggedComponent } from './insert-component.ts';

interface DragState {
  /** `dataTransfer` data is unreadable during dragover, so the dragged item lives here. */
  dragged: DraggedComponent | undefined;
  start: (item: DraggedComponent) => void;
  end: () => void;
}

export const useCatalogDrag = create<DragState>((set) => ({
  dragged: undefined,
  start: (dragged) => set({ dragged }),
  end: () => set({ dragged: undefined }),
}));

interface HookDragState {
  /** The hook being dragged and what dropping it on a screen does. */
  dragged: { name: string; drop: (screenId: string) => void } | undefined;
  start: (dragged: { name: string; drop: (screenId: string) => void }) => void;
  end: () => void;
}

export const useHookDrag = create<HookDragState>((set) => ({
  dragged: undefined,
  start: (dragged) => set({ dragged }),
  end: () => set({ dragged: undefined }),
}));
