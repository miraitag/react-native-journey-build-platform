import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import {
  setSpacing,
  updateLayout,
  type Command,
  type ComponentNode,
  type Layout,
  type Screen,
} from '@rnjb/core';
import { Segmented, Select, Switch, cx } from '@rnjb/ui';
import { useT } from '../app/preferences.ts';
import { alignmentFor, placeOf, type Distribution, type Place } from './alignment.ts';
import { CommitInput } from './CommitInput.tsx';

const PLACES: Place[] = ['start', 'center', 'end'];
type Direction = NonNullable<Layout['flexDirection']>;

/**
 * How a row or a column lays out its children, with the controls of a design tool: direction,
 * a 3×3 grid for where they sit, how they spread, stretch and wrap, and the gap between them.
 * Every control writes plain flexbox to the node's layout, so the `.rnjb` and the exported screen
 * carry it as it is.
 */
export function AlignmentFields({
  screen,
  node,
  run,
}: {
  screen: Screen;
  node: ComponentNode;
  run: ((command: Command) => void) | undefined;
}) {
  const i18n = useT();
  const layout = node.layout;
  const direction = layout.flexDirection ?? 'column';
  const place = placeOf(layout);
  const set = (next: Partial<Layout>) => run?.(updateLayout(screen.id, node.id, next));
  const gap = node.spacing.gap;
  const x = (value: Place) => i18n.t(`editor.align.x.${value}`);
  const y = (value: Place) => i18n.t(`editor.align.y.${value}`);
  return (
    <fieldset className="mt-2 flex flex-col gap-2" disabled={!run}>
      <legend className="sr-only">{i18n.t('editor.align.title')}</legend>
      <Segmented<Direction>
        iconOnly
        label={i18n.t('editor.align.direction')}
        value={direction}
        onValueChange={(flexDirection) => set({ flexDirection })}
        options={[
          { value: 'column', label: i18n.t('editor.align.column'), icon: <ArrowDown size={13} /> },
          { value: 'row', label: i18n.t('editor.align.row'), icon: <ArrowRight size={13} /> },
          {
            value: 'column-reverse',
            label: i18n.t('editor.align.columnReverse'),
            icon: <ArrowUp size={13} />,
          },
          {
            value: 'row-reverse',
            label: i18n.t('editor.align.rowReverse'),
            icon: <ArrowLeft size={13} />,
          },
        ]}
      />
      <div className="flex gap-3">
        <div
          role="group"
          aria-label={i18n.t('editor.align.grid')}
          className="grid size-[72px] shrink-0 grid-cols-3 grid-rows-3 gap-0.5 rounded-md bg-hover p-1"
        >
          {PLACES.map((row) =>
            PLACES.map((column) => {
              // A spread or stretched axis lights the whole line it covers.
              const onX = place.x === undefined || place.x === column;
              const onY = place.y === undefined || place.y === row;
              const exact = place.x === column && place.y === row;
              return (
                <button
                  key={`${row}-${column}`}
                  type="button"
                  aria-label={i18n.t('editor.align.cell', { y: y(row), x: x(column) })}
                  aria-pressed={exact}
                  onClick={() => set(alignmentFor(layout, column, row))}
                  className="group flex items-center justify-center rounded-sm hover:bg-panel"
                >
                  <span
                    className={cx(
                      'rounded-full',
                      exact
                        ? 'size-2 bg-accent'
                        : onX && onY
                          ? 'size-1.5 bg-accent/50'
                          : 'size-1 bg-fg-subtle group-hover:bg-fg-muted',
                    )}
                  />
                </button>
              );
            }),
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-2xs text-fg-muted">
          <Select
            aria-label={i18n.t('editor.align.distribution')}
            value={place.distribution ?? ''}
            onChange={(event) => {
              const value = event.target.value as Distribution | '';
              // Back to grouped: at the start of the main axis, where the grid can move it.
              set({ justifyContent: value === '' ? 'flex-start' : value });
            }}
          >
            <option value="">{i18n.t('editor.align.packed')}</option>
            <option value="space-between">{i18n.t('editor.align.between')}</option>
            <option value="space-around">{i18n.t('editor.align.around')}</option>
            <option value="space-evenly">{i18n.t('editor.align.evenly')}</option>
          </Select>
          <label className="flex items-center justify-between gap-2">
            {i18n.t('editor.align.stretch')}
            <Switch
              label={i18n.t('editor.align.stretch')}
              checked={place.stretch}
              // Off: the children keep their own size, at the start across.
              onCheckedChange={(on) => set({ alignItems: on ? 'stretch' : 'flex-start' })}
            />
          </label>
          <label className="flex items-center justify-between gap-2">
            {i18n.t('editor.align.wrap')}
            <Switch
              label={i18n.t('editor.align.wrap')}
              checked={layout.flexWrap === 'wrap'}
              onCheckedChange={(on) => set({ flexWrap: on ? 'wrap' : undefined })}
            />
          </label>
          <label className="flex items-center justify-between gap-2">
            {i18n.t('editor.align.gap')}
            <CommitInput
              mono
              className="w-16"
              label={i18n.t('editor.align.gap')}
              placeholder="0"
              value={gap?.type === 'literal' ? String(gap.value) : ''}
              onCommit={(text) => {
                const value = Number(text.trim());
                if (text.trim() !== '' && !(Number.isFinite(value) && value >= 0)) return;
                run?.(
                  setSpacing(
                    screen.id,
                    node.id,
                    'gap',
                    text.trim() === '' || value === 0 ? undefined : { type: 'literal', value },
                  ),
                );
              }}
            />
          </label>
        </div>
      </div>
    </fieldset>
  );
}

const SELF: {
  value: NonNullable<Layout['alignSelf']>;
  key: 'auto' | 'start' | 'center' | 'end' | 'stretch';
}[] = [
  { value: 'auto', key: 'auto' },
  { value: 'flex-start', key: 'start' },
  { value: 'center', key: 'center' },
  { value: 'flex-end', key: 'end' },
  { value: 'stretch', key: 'stretch' },
];

/** Where one child sits across its container, overriding the container's alignment. */
export function SelfAlignment({
  screen,
  node,
  run,
}: {
  screen: Screen;
  node: ComponentNode;
  run: ((command: Command) => void) | undefined;
}) {
  const i18n = useT();
  return (
    <label className="mt-2 flex items-center gap-2 text-2xs text-fg-muted">
      <span className="shrink-0">{i18n.t('editor.align.self')}</span>
      <Select
        className="min-w-0 flex-1"
        aria-label={i18n.t('editor.align.self')}
        disabled={!run}
        value={node.layout.alignSelf ?? 'auto'}
        onChange={(event) => {
          const value = event.target.value as NonNullable<Layout['alignSelf']>;
          run?.(
            updateLayout(screen.id, node.id, { alignSelf: value === 'auto' ? undefined : value }),
          );
        }}
      >
        {SELF.map(({ value, key }) => (
          <option key={value} value={value}>
            {i18n.t(`editor.align.self_${key}`)}
          </option>
        ))}
      </Select>
    </label>
  );
}
