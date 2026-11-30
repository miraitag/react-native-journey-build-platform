import {
  escapeRegExp,
  hookVariables,
  isEffectUsage,
  isStateHook,
  setterOf,
  type Screen,
} from '@rnjb/core';

/**
 * Where each hook of `screen` is declared in its generated screen file, as 1-based line numbers by
 * hook id. Hooks are found in order, each from where the previous one was, so two `useEffect`s
 * each get their own line.
 */
export function hookDeclarations(code: string, screen: Screen): Map<string, number> {
  const lines = code.split('\n');
  const variables = hookVariables(screen);
  const found = new Map<string, number>();
  let from = 0;
  for (const hook of screen.logic.hooks) {
    const variable = variables.get(hook.id);
    const pattern =
      isEffectUsage(hook) || !variable
        ? new RegExp(`^\\s*${escapeRegExp(hook.hook)}\\(`)
        : new RegExp(`^\\s*const\\s+(\\[\\s*)?${escapeRegExp(variable)}\\b`);
    const at = lines.findIndex((line, index) => index >= from && pattern.test(line));
    if (at < 0) continue;
    found.set(hook.id, at + 1);
    from = at + 1;
  }
  return found;
}

/**
 * Lines of a generated file that read a hook result (`count`, `setCount`), as 1-based line
 * numbers with the ids of the hooks they read.
 */
export function hookReads(code: string, screen: Screen): Map<number, string[]> {
  const variables = hookVariables(screen);
  const names = screen.logic.hooks.flatMap((hook) => {
    const variable = variables.get(hook.id);
    if (!variable) return [];
    const pattern = new RegExp(
      `\\b(${[variable, ...(isStateHook(hook) ? [setterOf(variable)] : [])].map(escapeRegExp).join('|')})\\b`,
    );
    return [{ id: hook.id, pattern }];
  });
  const reads = new Map<number, string[]>();
  code.split('\n').forEach((line, index) => {
    const ids = names.filter(({ pattern }) => pattern.test(line)).map(({ id }) => id);
    if (ids.length > 0) reads.set(index + 1, ids);
  });
  return reads;
}

/** Per hook id, how many lines of the screen (or component) function's JSX (from `  return (` on) read its result. */
export function hookUses(code: string, screen: Screen): Map<string, number> {
  const lines = code.split('\n');
  // Logic blocks above the screen function may return JSX too; only its own `return (` counts.
  const screenAt = lines.findIndex((line) =>
    /^export (function \w+Screen\(|const \w+ = \()/.test(line),
  );
  const start =
    screenAt < 0 ? 0 : lines.findIndex((line, i) => i > screenAt && /^\s*return \(/.test(line)) + 1;
  const uses = new Map<string, number>();
  for (const [line, ids] of hookReads(code, screen))
    if (start > 0 && line > start) for (const id of ids) uses.set(id, (uses.get(id) ?? 0) + 1);
  return uses;
}
