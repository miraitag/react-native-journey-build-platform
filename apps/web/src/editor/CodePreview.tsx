import { useEffect, useRef, useState } from 'react';
import { hookVariables, isEffectUsage, type RnjbDocument, type Screen } from '@rnjb/core';
import { Dialog, DialogContent, Segmented, Spinner, cx } from '@rnjb/ui';
import { useT } from '../app/preferences.ts';
import { ServiceError, localService } from '../services/local-service.ts';
import { useCodePreview } from '../services/hooks-store.ts';
import { useService } from '../services/service-store.ts';
import { hookDeclarations, hookReads, hookUses } from './hook-lines.ts';
import { KindMark } from './kinds.tsx';

/** A screen's own files, or `c:<id>` / `p:<id>`: a component's `.tsx` and `.props.ts`. */
type FileKind = 'viewModel' | 'screen' | 'uiState' | `c:${string}` | `p:${string}`;

interface Preview {
  files: Record<string, string>;
  paths: { screen: string; viewModel: string; uiState: string } | undefined;
  components: Record<string, { component: string; props: string }>;
}

/**
 * The code an export would write for one screen, with every hook found in it: where the view
 * model declares it and which lines of the screen read its result. Nothing is written.
 */
export function CodePreviewDialog({
  document,
  screen,
}: {
  document: RnjbDocument;
  screen: Screen | undefined;
}) {
  const i18n = useT();
  const target = useCodePreview((state) => state.target);
  const close = useCodePreview((state) => state.close);
  const open = target !== undefined && screen !== undefined;
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      {open && (
        <DialogContent
          title={i18n.t('editor.code.title', { screen: screen.name })}
          description={i18n.t('editor.code.description')}
          closeLabel={i18n.t('common.close')}
          width={760}
        >
          <PreviewBody document={document} screen={screen} hookId={target.hookId} />
        </DialogContent>
      )}
    </Dialog>
  );
}

function PreviewBody({
  document,
  screen,
  hookId,
}: {
  document: RnjbDocument;
  screen: Screen;
  hookId: string | undefined;
}) {
  const i18n = useT();
  const online = useService((state) => state.status === 'online');
  const [preview, setPreview] = useState<Preview>();
  const [failed, setFailed] = useState<string>();
  // A component frame shows only its own two files; a screen adds one pair per component it uses.
  const own = document.components?.find((component) => component.id === screen.id);
  const main: FileKind = own ? `c:${own.id}` : 'screen';
  const [file, setFile] = useState<FileKind>(main);
  const [focus, setFocus] = useState(hookId);
  const codeRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (!online) return;
    let live = true;
    localService
      .previewExport(document)
      .then(({ files, screenFiles, componentFiles }) => {
        if (live) setPreview({ files, paths: screenFiles[screen.id], components: componentFiles });
      })
      .catch((error: unknown) => {
        // Said here, in the dialog, so it never sits on «Generating» forever.
        if (live)
          setFailed(
            error instanceof ServiceError
              ? i18n.error(error.code, error.params).message
              : String(error),
          );
      });
    return () => {
      live = false;
    };
    // The preview is of the document as it was when the dialog opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  const componentIds = own
    ? [own.id]
    : [
        ...new Set(
          Object.values(screen.nodes).flatMap((node) =>
            node.kind === 'component' && node.instanceOf ? [node.instanceOf] : [],
          ),
        ),
      ];
  const pathOf = (kind: FileKind): string | undefined => {
    if (kind.startsWith('c:')) return preview?.components[kind.slice(2)]?.component;
    if (kind.startsWith('p:')) return preview?.components[kind.slice(2)]?.props;
    return preview?.paths?.[kind as 'screen' | 'viewModel' | 'uiState'];
  };
  const path = pathOf(file);
  const code = path ? (preview?.files[path] ?? '') : '';
  const mainCode = preview?.files[pathOf(main) ?? ''] ?? '';
  const declarations = hookDeclarations(mainCode, screen);
  const uses = hookUses(mainCode, screen);
  // Another component's code reads its own variables, not this owner's hooks.
  const foreign = /^[cp]:/.test(file) && file !== main && file !== `p:${own?.id}`;
  const reads = foreign ? new Map<number, string[]>() : hookReads(code, screen);
  const variables = hookVariables(screen);
  const kindOf = (id: string) =>
    screen.logic.hooks.find((hook) => hook.id === id && isEffectUsage(hook)) ? 'effect' : 'value';
  // Lines to mark in the file shown, by the hooks they belong to.
  const marked = new Map<number, string[]>([...reads].map(([line, ids]) => [line, [...ids]]));
  if (file === main)
    for (const [id, line] of declarations) {
      const ids = marked.get(line) ?? [];
      if (!ids.includes(id)) marked.set(line, [...ids, id]);
    }

  useEffect(() => {
    if (!focus || !preview) return;
    const line =
      file === main
        ? declarations.get(focus)
        : [...reads].find(([, ids]) => ids.includes(focus))?.[0];
    if (line)
      codeRef.current?.querySelector(`[data-line="${line}"]`)?.scrollIntoView({ block: 'center' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, preview, file]);

  if (!online) return <p className="text-sm text-fg-muted">{i18n.t('editor.code.offline')}</p>;
  if (failed) return <p className="text-sm text-danger-fg">{failed}</p>;
  if (!preview)
    return (
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <Spinner size={14} />
        {i18n.t('editor.code.loading')}
      </p>
    );

  return (
    <div className="flex flex-col gap-3">
      {screen.logic.hooks.length > 0 && (
        <ul aria-label={i18n.t('editor.code.hooks')} className="flex flex-wrap gap-1">
          {screen.logic.hooks.map((hook) => {
            const line = declarations.get(hook.id);
            const used = uses.get(hook.id) ?? 0;
            return (
              <li key={hook.id}>
                <button
                  type="button"
                  aria-pressed={focus === hook.id}
                  onClick={() => {
                    setFocus(hook.id);
                    setFile(main);
                  }}
                  className={cx(
                    'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs',
                    focus === hook.id
                      ? 'bg-accent-subtle text-accent-fg shadow-[inset_0_0_0_1px_var(--accent-line)]'
                      : 'text-fg-muted shadow-[inset_0_0_0_1px_var(--line-subtle)] hover:text-fg',
                  )}
                >
                  <KindMark kind={kindOf(hook.id)} size={8} />
                  <span className="font-mono">{variables.get(hook.id) ?? hook.hook}</span>
                  <span className="text-fg-subtle">
                    {line ? i18n.t('editor.code.atLine', { line }) : i18n.t('editor.code.notFound')}
                    {!isEffectUsage(hook) && ` · ${i18n.t('editor.code.reads', { count: used })}`}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Segmented<FileKind>
        label={i18n.t('editor.code.file')}
        value={file}
        onValueChange={setFile}
        options={[
          ...(own
            ? []
            : [
                { value: 'viewModel' as const, label: i18n.t('editor.code.viewModel') },
                { value: 'screen' as const, label: i18n.t('editor.code.screen') },
                { value: 'uiState' as const, label: i18n.t('editor.code.uiState') },
              ]),
          ...componentIds.flatMap((id) => {
            const name = document.components?.find((component) => component.id === id)?.name;
            return name && preview.components[id]
              ? [
                  { value: `c:${id}` as const, label: name },
                  { value: `p:${id}` as const, label: `${name}.props` },
                ]
              : [];
          }),
        ]}
      />
      <p className="font-mono text-2xs break-all text-fg-subtle">{path}</p>
      <ol
        ref={codeRef}
        aria-label={path}
        className="max-h-[52vh] overflow-auto rounded-md bg-canvas py-2 font-mono text-xs leading-5"
      >
        {code.split('\n').map((text, index) => {
          const line = index + 1;
          const ids = marked.get(line);
          const kind = ids?.[0] ? kindOf(ids[0]) : undefined;
          return (
            <li
              key={line}
              data-line={line}
              className={cx(
                'flex gap-3 pr-3',
                kind === 'value' && 'bg-[color-mix(in_oklch,var(--kind-value)_10%,transparent)]',
                kind === 'effect' && 'bg-[color-mix(in_oklch,var(--kind-effect)_12%,transparent)]',
                ids?.includes(focus ?? '') && 'shadow-[inset_3px_0_0_var(--selection-color)]',
                kind && !ids?.includes(focus ?? '') && 'shadow-[inset_2px_0_0_var(--line)]',
              )}
            >
              <span className="tabular w-10 shrink-0 text-right text-fg-subtle select-none">
                {line}
              </span>
              <span className="whitespace-pre text-fg">{text || ' '}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
