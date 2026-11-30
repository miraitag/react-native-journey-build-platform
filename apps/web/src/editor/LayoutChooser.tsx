import { cx } from '@rnjb/ui';
import type { LayoutPreset } from './layout.ts';

/** Little diagrams of the presets: safe area, scroll (dashed) and fixed header and footer. */
const PRESET_SHAPES: Record<LayoutPreset, ('fixed' | 'scroll' | 'fill')[]> = {
  simple: ['fill'],
  scroll: ['scroll'],
  sections: ['fixed', 'scroll', 'fixed'],
};

/**
 * An empty screen starts by its layout (the team rule "layout first"): the usual shapes of a
 * React Native screen, one click each. Rows and columns are added later from the catalog.
 */
export function LayoutChooser({
  top,
  title,
  body,
  labels,
  onChoose,
}: {
  top: number;
  title: string;
  body: string;
  labels: Record<LayoutPreset, string>;
  onChoose: (preset: LayoutPreset) => void;
}) {
  return (
    <div
      // Drops go through to the screen: a layout container can also be dragged from the catalog.
      className="pointer-events-none absolute inset-x-0 flex flex-col items-center gap-3 px-6 pt-10 text-center"
      style={{ top }}
    >
      <p className="text-sm font-semibold text-fg">{title}</p>
      <p className="max-w-[30ch] text-xs text-fg-muted">{body}</p>
      <div className="flex w-full max-w-[280px] flex-col gap-2">
        {(Object.keys(PRESET_SHAPES) as LayoutPreset[]).map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onChoose(preset);
            }}
            className="pointer-events-auto flex items-center gap-3 rounded-lg bg-panel p-2 text-left text-xs text-fg shadow-[0_0_0_1px_var(--line)] hover:shadow-[0_0_0_1.5px_var(--selection-color)]"
          >
            <span
              aria-hidden
              className="flex h-14 w-9 shrink-0 flex-col gap-0.5 rounded-sm p-0.5 shadow-[0_0_0_1px_var(--line)]"
            >
              {PRESET_SHAPES[preset].map((shape, index) => (
                <span
                  key={index}
                  className={cx(
                    'rounded-[2px]',
                    shape === 'fixed'
                      ? 'h-2.5 bg-accent/40'
                      : shape === 'scroll'
                        ? 'flex-1 border border-dashed border-accent'
                        : 'flex-1 bg-accent/15',
                  )}
                />
              ))}
            </span>
            {labels[preset]}
          </button>
        ))}
      </div>
    </div>
  );
}
