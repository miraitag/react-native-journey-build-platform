import { useState } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import { toast } from 'sonner';
import type { Command, RnjbDocument, Screen } from '@rnjb/core';
import {
  Badge,
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
  IconButton,
  Input,
  cx,
} from '@rnjb/ui';
import type { MessageKey } from '@rnjb/i18n';
import { useT } from '../app/preferences.ts';
import {
  addHookTo,
  useHookDefinitions,
  useHookFocus,
  type HookDefinition,
  type HookOrigin,
} from '../services/hooks-store.ts';
import { useHookDrag } from './catalog-drag.ts';
import { KindMark } from './kinds.tsx';

const ORIGIN_KEYS: Record<HookOrigin, MessageKey> = {
  builtin: 'editor.hooks.origin.builtin',
  library: 'editor.hooks.origin.library',
  pack: 'editor.hooks.origin.pack',
};

/**
 * Every hook a screen can call, grouped by the library that exports it: React's own, those
 * extracted from the workspace libraries and the team's hooks packs. Drag one onto a screen of the
 * board, or add it to the selected screen.
 */
export function HooksPanel({
  document,
  screen,
  editable,
  onRun,
  onShowHook,
}: {
  document: RnjbDocument;
  screen: Screen | undefined;
  editable: boolean;
  onRun: (command: Command) => void;
  /** Selects the screen and opens Logic, where the new hook is set up. */
  onShowHook: (screenId: string) => void;
}) {
  const i18n = useT();
  const definitions = useHookDefinitions();
  const startDrag = useHookDrag((state) => state.start);
  const endDrag = useHookDrag((state) => state.end);
  const [query, setQuery] = useState('');
  /** Libraries opened or closed by hand, against the default (only React open). */
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const needle = query.trim().toLowerCase();
  const shown = definitions.filter(
    (hook) =>
      needle === '' ||
      `${hook.name} ${hook.library} ${hook.description ?? ''}`.toLowerCase().includes(needle),
  );
  const libraries = [...new Set(shown.map((hook) => hook.library))];
  const focus = useHookFocus((state) => state.focus);
  const add = (screenId: string, hook: HookDefinition) => {
    let created: string | undefined;
    onRun(addHookTo(document, screenId, hook, (id) => (created = id)));
    if (!created) return;
    onShowHook(screenId);
    focus(created);
    const target =
      screen?.id === screenId
        ? screen
        : document.screens.find((candidate) => candidate.id === screenId);
    toast.success(i18n.t('editor.logic.added', { name: hook.name, screen: target?.name ?? '' }), {
      description: i18n.t('editor.logic.addedBody'),
    });
  };

  const used = new Map<string, number>();
  for (const usage of screen?.logic.hooks ?? [])
    used.set(
      `${usage.library}|${usage.hook}`,
      (used.get(`${usage.library}|${usage.hook}`) ?? 0) + 1,
    );
  // Searching shows every match; otherwise only React opens, the rest on demand.
  const isOpen = (library: string) =>
    needle !== '' || (toggled.has(library) ? library !== 'react' : library === 'react');

  return (
    <div className="flex flex-col pb-3">
      <div className="sticky top-0 z-10 flex flex-col gap-1.5 bg-panel px-3 pb-2">
        <Input
          size="sm"
          type="search"
          aria-label={i18n.t('editor.hooks.search')}
          placeholder={i18n.t('editor.hooks.search')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <p className="text-2xs text-fg-subtle">{i18n.t('editor.hooks.hint')}</p>
      </div>
      {libraries.length === 0 && (
        <p className="px-3 text-sm text-fg-muted">{i18n.t('editor.hooks.none')}</p>
      )}
      {libraries.map((library) => {
        const hooks = shown.filter((hook) => hook.library === library);
        const origins = [...new Set(hooks.map((hook) => hook.origin))];
        const open = isOpen(library);
        return (
          <section key={library} aria-label={library} className="border-t border-line-subtle">
            <button
              type="button"
              aria-expanded={open}
              onClick={() =>
                setToggled((current) => {
                  const next = new Set(current);
                  if (!next.delete(library)) next.add(library);
                  return next;
                })
              }
              className="flex h-8 w-full items-center gap-1.5 px-3 text-left hover:bg-hover"
            >
              <ChevronRight
                size={12}
                aria-hidden
                className={cx('shrink-0 text-fg-subtle transition-transform', open && 'rotate-90')}
              />
              <span className="min-w-0 shrink truncate font-mono text-xs font-medium">
                {library}
              </span>
              <span className="min-w-0 flex-1 truncate text-2xs text-fg-subtle">
                {origins.map((origin) => i18n.t(ORIGIN_KEYS[origin])).join(' · ')}
              </span>
              <span className="tabular w-5 text-right text-2xs text-fg-subtle">{hooks.length}</span>
            </button>
            {open && (
              <ul className="flex flex-col px-1.5 pb-1.5">
                {hooks.map((hook) => {
                  const count = used.get(`${hook.library}|${hook.name}`) ?? 0;
                  const params = Object.entries(hook.params ?? {});
                  return (
                    <li
                      key={hook.name}
                      draggable={editable}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = 'copy';
                        event.dataTransfer.setData('text/plain', hook.name);
                        startDrag({ name: hook.name, drop: (screenId) => add(screenId, hook) });
                      }}
                      onDragEnd={endDrag}
                      className={cx(
                        'group flex gap-2 rounded-md px-1.5 py-1.5 hover:bg-hover',
                        editable && 'cursor-grab active:cursor-grabbing',
                      )}
                    >
                      <HoverCard openDelay={250} closeDelay={120}>
                        <HoverCardTrigger asChild>
                          <div
                            tabIndex={0}
                            className="flex min-w-0 flex-1 gap-2 rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-accent"
                          >
                            <span className="flex h-4 w-3 shrink-0 items-center justify-center">
                              <KindMark kind={hook.isEffect ? 'effect' : 'value'} size={9} />
                            </span>
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span className="flex items-center gap-1.5">
                                <span className="shrink-0 font-mono text-xs font-medium">
                                  {hook.name}
                                </span>
                                {hook.isEffect && (
                                  <span className="text-2xs text-kind-effect">
                                    {i18n.t('editor.hooks.effect')}
                                  </span>
                                )}
                              </span>
                              {hook.description && (
                                <p className="line-clamp-2 text-2xs text-fg-muted">
                                  {hook.description}
                                </p>
                              )}
                            </div>
                          </div>
                        </HoverCardTrigger>
                        <HoverCardContent side="right" align="start">
                          <div className="flex flex-col gap-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="flex min-w-0 items-center gap-1.5">
                                <KindMark kind={hook.isEffect ? 'effect' : 'value'} size={9} />
                                <span className="truncate font-mono text-xs font-semibold">
                                  {hook.name}
                                </span>
                              </span>
                              <div className="flex shrink-0 items-center gap-1">
                                {hook.isEffect && (
                                  <Badge tone="warning">{i18n.t('editor.hooks.effect')}</Badge>
                                )}
                                <Badge>{i18n.t(ORIGIN_KEYS[hook.origin])}</Badge>
                              </div>
                            </div>
                            {hook.description && (
                              <p className="text-xs leading-relaxed whitespace-pre-wrap text-fg">
                                {hook.description}
                              </p>
                            )}
                            <pre className="overflow-x-auto rounded-md bg-panel px-2 py-1.5 font-mono text-2xs whitespace-pre-wrap break-all text-fg-muted">
                              {hook.signature}
                            </pre>
                            {params.length > 0 && (
                              <dl className="flex flex-col gap-1 border-t border-line-subtle pt-2">
                                {params.map(([paramName, paramDesc]) => (
                                  <div key={paramName} className="flex flex-col gap-0.5">
                                    <dt className="font-mono text-2xs font-medium text-fg">
                                      {paramName}
                                    </dt>
                                    <dd className="text-2xs leading-snug text-fg-muted">
                                      {paramDesc}
                                    </dd>
                                  </div>
                                ))}
                              </dl>
                            )}
                            <p className="truncate border-t border-line-subtle pt-1.5 font-mono text-2xs text-fg-subtle">
                              {`import { ${hook.name} } from '${hook.importPath}'`}
                            </p>
                          </div>
                        </HoverCardContent>
                      </HoverCard>
                      {count > 0 && (
                        <span
                          title={i18n.t('editor.hooks.inScreen', { count })}
                          className="tabular mt-0.5 shrink-0 text-2xs text-kind-value"
                        >
                          ×{count}
                        </span>
                      )}
                      <IconButton
                        size="sm"
                        label={i18n.t('editor.hooks.add', {
                          name: hook.name,
                          screen: screen?.name ?? '',
                        })}
                        icon={<Plus size={13} />}
                        disabled={!editable || !screen}
                        className="shrink-0 opacity-60 group-hover:opacity-100 focus-visible:opacity-100"
                        onClick={() => screen && add(screen.id, hook)}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
