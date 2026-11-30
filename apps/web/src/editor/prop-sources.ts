import { hookVariables, type PropValue, type RnjbDocument, type Screen } from '@rnjb/core';

/** Something of the screen's logic a prop can read: a hook result or a form field. */
export interface PropSource {
  kind: 'hook' | 'form';
  /** What the prop will read, as written in the exported screen. */
  label: string;
  /** Where it comes from: the hook or the form. */
  origin: string;
  value: PropValue;
}

/**
 * What a prop of `screen` can be connected to. Hook results are read as an expression (the
 * exporter hands them to the screen); fields come from the form the view model creates, the
 * first of the screen.
 */
export function propSources(document: RnjbDocument, screen: Screen): PropSource[] {
  const variables = hookVariables(screen);
  const hooks = screen.logic.hooks.flatMap((hook): PropSource[] => {
    const variable = variables.get(hook.id);
    return variable
      ? [
          {
            kind: 'hook',
            label: variable,
            origin: hook.hook,
            value: { type: 'expression', code: variable },
          },
        ]
      : [];
  });
  const form = document.forms.find((candidate) => candidate.screenId === screen.id);
  const fields = (form?.fields ?? []).map((field): PropSource => ({
    kind: 'form',
    label: `form.watch('${field.name}')`,
    origin: form?.name ?? '',
    value: { type: 'binding', source: 'form', path: field.name },
  }));
  return [...hooks, ...fields];
}
