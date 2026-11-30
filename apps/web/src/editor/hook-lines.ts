import {
  escapeRegExp,
  hookVariables,
  isEffectUsage,
  isStateHook,
  setterOf,
  type Screen,
} from '@rnjb/core';

/**
 * Where each hook of `screen` is declared in its generated view model, as 1-based line numbers by
 * hook id. Hooks are found in order, each from where the previous one was, so two `useEffect`s
 * each get their own line.
 */
export function hookDeclarations(viewModel: string, screen: Screen): Map<string, number> {
  const lines = viewModel.split('\n');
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
