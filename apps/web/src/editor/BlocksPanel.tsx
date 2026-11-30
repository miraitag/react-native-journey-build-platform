import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { extractFragment, withStrings, type RnjbDocument, type Screen } from '@rnjb/core';
import { MoreHorizontal, Pencil, Replace, Trash2 } from 'lucide-react';
import {
  Button,
  EmptyState,
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  cx,
} from '@rnjb/ui';
import { useT } from '../app/preferences.ts';
import { reportError } from '../app/report-error.ts';
import { isOwnBlock, useBlocks, type Block } from '../services/blocks-store.ts';
import { useLibraries } from '../services/library-store.ts';
import { useService } from '../services/service-store.ts';
import { blockFromFragment, blockId, draggedOfBlock } from './blocks.ts';
import { useCatalogDrag } from './catalog-drag.ts';
import { RenameInput } from './CommitInput.tsx';
import type { DraggedComponent } from './insert-component.ts';
import { packVersion } from './manifests.ts';

/** Blocks (§7.5): save the selection as a block, then drag or add it as one unit. */
export function BlocksPanel({
  document,
  screen,
  selection,
  onAdd,
}: {
  document: RnjbDocument;
  screen: Screen | undefined;
  /** Selected node ids of the screen, primary first. */
  selection: readonly string[];
  /** Present when a screen is selected and the document is editable. */
  onAdd?: ((item: DraggedComponent) => void) | undefined;
}) {
  const i18n = useT();
  const online = useService((state) => state.status === 'online');
  const blocks = useBlocks((state) => state.blocks);
  const own = useBlocks((state) => state.own);
  const load = useBlocks((state) => state.load);
  const save = useBlocks((state) => state.save);
  const setOwn = useBlocks((state) => state.setOwn);
  const packs = useLibraries((state) => state.packs);
  const startDrag = useCatalogDrag((state) => state.start);
  const endDrag = useCatalogDrag((state) => state.end);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [renaming, setRenaming] = useState<string>();

  useEffect(() => {
    if (online) load().catch((error: unknown) => reportError(error));
  }, [online, load]);

  const fragment = screen && extractFragment(screen, selection);
  const canSave = online && fragment !== undefined && name.trim() !== '' && !saving;

  const container = () => ({
    package: 'react-native',
    component: 'View',
    version: packVersion(packs, 'react-native'),
  });

  const onSave = async () => {
    if (!fragment) return;
    const label = name.trim();
    const taken = new Set(own?.blocks.map((block) => block.id));
    const block = blockFromFragment(
      withStrings(fragment, document.strings),
      label,
      blockId(label, taken),
      container(),
    );
    setSaving(true);
    try {
      await save(block);
      setName('');
      toast.success(i18n.t('editor.blocks.saved', { name: label }));
    } catch (error) {
      reportError(error, i18n);
    } finally {
      setSaving(false);
    }
  };

  /** Rewrites the workspace's blocks; the toast undoes it by writing back what was there. */
  const change = (next: Block[], message: string) => {
    const before = [...(own?.blocks ?? [])];
    setOwn(next).then(
      () =>
        toast.success(message, {
          action: {
            label: i18n.t('editor.topbar.undo'),
            onClick: () => void setOwn(before).catch((error: unknown) => reportError(error, i18n)),
          },
        }),
      (error: unknown) => reportError(error, i18n),
    );
  };
  const replaceIn = (target: Block, updated: Block) =>
    (own?.blocks ?? []).map((block) => (block.id === target.id ? updated : block));

  if (!online) {
    return (
      <EmptyState title={i18n.t('editor.blocks.emptyTitle')}>
        {i18n.t('editor.catalog.needsService')}
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-3 px-3 pb-3">
      <form
        className="flex flex-col gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSave) void onSave();
        }}
      >
        <Input
          size="sm"
          aria-label={i18n.t('editor.blocks.name')}
          placeholder={i18n.t('editor.blocks.name')}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Button type="submit" size="sm" disabled={!canSave}>
          {i18n.t('editor.blocks.save')}
        </Button>
        {/* Say what the selection gives, so a click on the screen's root never looks ignored. */}
        <p className={cx('text-2xs', fragment ? 'text-accent-fg' : 'text-fg-muted')}>
          {fragment
            ? i18n.t('editor.blocks.selected', {
                count: String(Object.keys(fragment.nodes).length),
              })
            : i18n.t(selection.length > 0 ? 'editor.blocks.rootOnly' : 'editor.blocks.selectFirst')}
        </p>
      </form>
      {blocks.length === 0 ? (
        <EmptyState title={i18n.t('editor.blocks.emptyTitle')}>
          {i18n.t('editor.blocks.emptyBody')}
        </EmptyState>
      ) : (
        <ul aria-label={i18n.t('editor.panels.blocks')} className="flex flex-col">
          {blocks.map(({ key, block }) =>
            renaming === key ? (
              <li key={key}>
                <RenameInput
                  initial={block.name}
                  label={i18n.t('editor.blocks.rename')}
                  onDone={(next) => {
                    setRenaming(undefined);
                    if (next && next !== block.name)
                      change(
                        replaceIn(block, { ...block, name: next }),
                        i18n.t('editor.blocks.saved', { name: next }),
                      );
                  }}
                />
              </li>
            ) : (
              <li
                key={key}
                title={isOwnBlock(key) ? undefined : i18n.t('editor.blocks.teamPack')}
                className="group flex items-center rounded-sm [contain-intrinsic-size:auto_28px] [content-visibility:auto] hover:bg-hover"
              >
                <button
                  type="button"
                  disabled={!onAdd}
                  draggable={Boolean(onAdd)}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'copy';
                    event.dataTransfer.setData('text/plain', block.name);
                    startDrag(draggedOfBlock(block, key));
                  }}
                  onDragEnd={endDrag}
                  aria-label={i18n.t('editor.catalog.add', { name: block.name })}
                  onClick={() => onAdd?.(draggedOfBlock(block, key))}
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 px-1.5 py-1 text-left text-sm disabled:cursor-default"
                >
                  <span className="truncate">{block.name}</span>
                </button>
                {isOwnBlock(key) && (
                  <Menu>
                    <MenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={i18n.t('editor.blocks.actions', { name: block.name })}
                        className="mr-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-fg-muted opacity-0 group-hover:opacity-100 hover:bg-active hover:text-fg focus-visible:opacity-100 data-[state=open]:opacity-100"
                      >
                        <MoreHorizontal size={14} aria-hidden />
                      </button>
                    </MenuTrigger>
                    <MenuContent align="end">
                      <MenuItem icon={<Pencil size={14} />} onSelect={() => setRenaming(key)}>
                        {i18n.t('editor.blocks.rename')}
                      </MenuItem>
                      <MenuItem
                        icon={<Replace size={14} />}
                        disabled={!fragment}
                        onSelect={() => {
                          if (!fragment) return;
                          const updated = blockFromFragment(
                            withStrings(fragment, document.strings),
                            block.name,
                            block.id,
                            container(),
                          );
                          change(
                            replaceIn(block, updated),
                            i18n.t('editor.blocks.replaced', { name: block.name }),
                          );
                        }}
                      >
                        {i18n.t('editor.blocks.replace')}
                      </MenuItem>
                      <MenuSeparator />
                      <MenuItem
                        icon={<Trash2 size={14} />}
                        tone="danger"
                        onSelect={() =>
                          change(
                            (own?.blocks ?? []).filter((candidate) => candidate.id !== block.id),
                            i18n.t('editor.blocks.removed', { name: block.name }),
                          )
                        }
                      >
                        {i18n.t('editor.blocks.remove')}
                      </MenuItem>
                    </MenuContent>
                  </Menu>
                )}
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}
