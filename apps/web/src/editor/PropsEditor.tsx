import { useState, type ReactNode } from 'react';
import { Anchor, ArrowLeftRight, Link2, ListChecks, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  convertPropToString,
  defaultItemValue,
  defaultPropValue,
  setString,
  type Command,
  type ComponentNode,
  type ComponentProp,
  type JsonValue,
  type PropValue,
  type PropValueType,
} from '@rnjb/core';
import type { ComponentManifest, LibraryPack, PropItemManifest } from '@rnjb/pack-schema';
import {
  Button,
  IconButton,
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  Select,
  Switch,
} from '@rnjb/ui';
import { useT } from '../app/preferences.ts';
import { CommitInput } from './CommitInput.tsx';
import { convertedValue, convertibleTypes, seedText, tokenOptions } from './prop-conversion.ts';
import { setPropCommand } from './prop-combinations.ts';
import { initialPropValue, orderPropNames, parseLiteralInput } from './prop-editing.ts';
import type { PropSource } from './prop-sources.ts';

type PropManifest = ComponentManifest['props'][number];

/** Inside a component: its node props can become props of the component, and back. */
export interface PropExposure {
  onExpose: (prop: string) => void;
  onUnexpose: (name: string) => void;
}

interface PropsEditorProps {
  node: ComponentNode;
  /** The props of the component an instance stands for: they replace the manifest's. */
  fields?: readonly ComponentProp[] | undefined;
  exposure?: PropExposure | undefined;
  /** Hook results and form fields of the screen a prop can be connected to. */
  sources?: readonly PropSource[] | undefined;
  screenId: string;
  manifest: ComponentManifest | undefined;
  /** Library pack of the node: source of tokens and icon names. */
  pack?: LibraryPack | undefined;
  strings: Record<string, string>;
  editable: boolean;
  onRun: (command: Command) => void;
  /** Read-only rendering for values that have no inline control (token, icon, binding). */
  renderValue: (value: PropValue) => ReactNode;
}

const isPlainObject = (value: JsonValue): value is Record<string, JsonValue> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function JsonValueControl({
  name,
  kind,
  typeText,
  options,
  fields,
  item,
  componentName,
  value,
  onChange,
}: {
  name: string;
  kind: string;
  typeText?: string | undefined;
  options: PropManifest['options'];
  fields: PropManifest['fields'];
  item: PropItemManifest | undefined;
  componentName: string;
  value: JsonValue;
  onChange: (value: JsonValue) => void;
}) {
  const i18n = useT();
  if (Array.isArray(value)) {
    return (
      <ArrayControl
        name={name}
        item={item}
        componentName={componentName}
        value={value}
        onChange={onChange}
      />
    );
  }
  if (isPlainObject(value)) {
    return (
      <ObjectControl
        name={name}
        fields={fields}
        componentName={componentName}
        value={value}
        onChange={onChange}
      />
    );
  }
  if (typeof value === 'boolean') {
    return <Switch label={name} checked={value} onCheckedChange={onChange} />;
  }
  if (options && options.length > 0) {
    const current = String(value);
    return (
      <Select
        aria-label={name}
        value={current}
        onChange={(event) => {
          const picked = options.find((option) => String(option) === event.target.value);
          if (picked !== undefined) onChange(picked);
        }}
      >
        {!options.some((option) => String(option) === current) && (
          <option value={current}>{current}</option>
        )}
        {options.map((option) => (
          <option key={String(option)} value={String(option)}>
            {String(option)}
          </option>
        ))}
      </Select>
    );
  }
  const effectiveKind =
    kind === 'unknown' && typeof value === 'number' && !typeText?.includes('DimensionValue')
      ? 'number'
      : kind;
  return (
    <CommitInput
      label={name}
      value={value === null ? '' : String(value)}
      onCommit={(text) => {
        const parsed = parseLiteralInput(effectiveKind, text, typeText);
        if (parsed) onChange(parsed.value);
        else if (effectiveKind === 'object' || effectiveKind === 'array') {
          toast.error(i18n.t('editor.inspector.invalidJson'));
        }
      }}
    />
  );
}

function ObjectControl({
  name,
  fields,
  componentName,
  value,
  onChange,
}: {
  name: string;
  fields: PropManifest['fields'];
  componentName: string;
  value: Record<string, JsonValue>;
  onChange: (value: Record<string, JsonValue>) => void;
}) {
  const i18n = useT();
  if (!fields || fields.length === 0) {
    return (
      <CommitInput
        mono
        label={name}
        value={JSON.stringify(value)}
        onCommit={(text) => {
          const parsed = parseLiteralInput('object', text);
          if (parsed && isPlainObject(parsed.value)) onChange(parsed.value);
          else toast.error(i18n.t('editor.inspector.invalidJson'));
        }}
      />
    );
  }
  const byName = new Map(fields.map((field) => [field.name, field]));
  const keys = orderPropNames(
    [...new Set([...fields.map((field) => field.name), ...Object.keys(value)])],
    (key) => Object.hasOwn(value, key),
    (key) => byName.get(key)?.optional === false,
  );
  const setField = (key: string, next: JsonValue | undefined) => {
    const copy = { ...value };
    if (next === undefined) delete copy[key];
    else copy[key] = next;
    onChange(copy);
  };
  return (
    <div className="mt-1 flex flex-col gap-1 border-l border-border pl-2">
      {keys.map((key) => {
        const field = byName.get(key);
        const has = Object.hasOwn(value, key);
        const fieldValue = has ? value[key] : undefined;
        const isNestedBlock =
          fieldValue !== undefined &&
          (Array.isArray(fieldValue) ||
            (isPlainObject(fieldValue) && (field?.fields?.length ?? 0) > 0));
        if (!has) {
          const fallback = field ? defaultPropValue(field, componentName) : undefined;
          const seed: JsonValue =
            fallback?.type === 'literal'
              ? fallback.value
              : field?.kind === 'number'
                ? 0
                : field?.kind === 'boolean'
                  ? false
                  : '';
          return (
            <div key={key} className="grid grid-cols-[84px_1fr_auto] items-center gap-1.5 py-0.5">
              <span className="truncate font-mono text-2xs text-fg-muted" title={key}>
                {key}
              </span>
              <span className="truncate text-2xs text-fg-subtle">{field?.type ?? '—'}</span>
              <IconButton
                label={i18n.t('editor.inspector.setProp', { name: `${name}.${key}` })}
                icon={<Plus size={12} />}
                onClick={() => setField(key, seed as JsonValue)}
              />
            </div>
          );
        }
        return (
          <div
            key={key}
            className={
              isNestedBlock
                ? 'flex flex-col gap-1 py-0.5'
                : 'grid grid-cols-[84px_1fr_auto] items-center gap-1.5 py-0.5'
            }
          >
            <div
              className={isNestedBlock ? 'flex items-center justify-between gap-1.5' : 'contents'}
            >
              <span className="truncate font-mono text-2xs text-fg-muted" title={key}>
                {key}
              </span>
              {!isNestedBlock && (
                <div className="min-w-0">
                  <JsonValueControl
                    name={`${name}.${key}`}
                    kind={field?.kind ?? 'unknown'}
                    options={field?.options}
                    fields={field?.fields}
                    item={field?.item}
                    componentName={componentName}
                    value={fieldValue as JsonValue}
                    onChange={(next) => setField(key, next)}
                  />
                </div>
              )}
              {field?.optional !== false && (
                <IconButton
                  label={i18n.t('editor.inspector.clearProp', { name: `${name}.${key}` })}
                  icon={<X size={12} />}
                  onClick={() => setField(key, undefined)}
                />
              )}
            </div>
            {isNestedBlock && (
              <JsonValueControl
                name={`${name}.${key}`}
                kind={field?.kind ?? 'unknown'}
                options={field?.options}
                fields={field?.fields}
                item={field?.item}
                componentName={componentName}
                value={fieldValue as JsonValue}
                onChange={(next) => setField(key, next)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function ArrayControl({
  name,
  item,
  componentName,
  value,
  onChange,
}: {
  name: string;
  item: PropItemManifest | undefined;
  componentName: string;
  value: JsonValue[];
  onChange: (value: JsonValue[]) => void;
}) {
  const i18n = useT();
  const updateAt = (index: number, next: JsonValue) =>
    onChange(value.map((entry, idx) => (idx === index ? next : entry)));
  const removeAt = (index: number) => onChange(value.filter((_, idx) => idx !== index));
  const addItem = () =>
    onChange([...value, defaultItemValue(item ?? { kind: 'string' }, componentName, value.length)]);
  return (
    <div className="mt-1 flex flex-col gap-1 border-l border-border pl-2">
      {value.map((entry, index) => {
        const isNestedBlock =
          Array.isArray(entry) || (isPlainObject(entry) && (item?.fields?.length ?? 0) > 0);
        return (
          <div
            key={index}
            className={
              isNestedBlock
                ? 'flex flex-col gap-1 py-0.5'
                : 'grid grid-cols-[1fr_auto] items-center gap-1 py-0.5'
            }
          >
            {isNestedBlock ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-2xs text-fg-subtle">{`[${index}]`}</span>
                  <IconButton
                    label={i18n.t('editor.inspector.removeItem', { index: index + 1 })}
                    icon={<X size={12} />}
                    onClick={() => removeAt(index)}
                  />
                </div>
                <JsonValueControl
                  name={`${name}[${index}]`}
                  kind={item?.kind ?? 'unknown'}
                  options={item?.options}
                  fields={item?.fields}
                  item={item?.item}
                  componentName={componentName}
                  value={entry}
                  onChange={(next) => updateAt(index, next)}
                />
              </>
            ) : (
              <>
                <div className="min-w-0">
                  <JsonValueControl
                    name={`${name}[${index}]`}
                    kind={item?.kind ?? 'unknown'}
                    options={item?.options}
                    fields={item?.fields}
                    item={item?.item}
                    componentName={componentName}
                    value={entry}
                    onChange={(next) => updateAt(index, next)}
                  />
                </div>
                <IconButton
                  label={i18n.t('editor.inspector.removeItem', { index: index + 1 })}
                  icon={<X size={12} />}
                  onClick={() => removeAt(index)}
                />
              </>
            )}
          </div>
        );
      })}
      <Button size="sm" variant="ghost" className="self-start px-1.5 text-2xs" onClick={addItem}>
        <Plus size={12} aria-hidden />
        {i18n.t('editor.inspector.addItem')}
      </Button>
    </div>
  );
}

function LiteralControl({
  name,
  prop,
  componentName,
  value,
  onChange,
}: {
  name: string;
  prop: PropManifest | undefined;
  componentName: string;
  value: Extract<PropValue, { type: 'literal' }>;
  onChange: (value: PropValue) => void;
}) {
  return (
    <JsonValueControl
      name={name}
      kind={prop?.kind ?? 'unknown'}
      typeText={prop?.type}
      options={prop?.options}
      fields={prop?.fields}
      item={prop?.item}
      componentName={componentName}
      value={value.value}
      onChange={(next) => onChange({ type: 'literal', value: next })}
    />
  );
}

/** Above this many props the inspector offers a filter. */
const FILTER_FROM = 12;

/**
 * Props of one component node (§9.4): one row per manifest prop plus any extra prop the node
 * already has. The control follows the value type; unset props offer a typed default.
 */
export function PropsEditor({
  node,
  fields,
  exposure,
  sources = [],
  screenId,
  manifest,
  pack,
  strings,
  editable,
  onRun,
  renderValue,
}: PropsEditorProps) {
  const i18n = useT();
  const [query, setQuery] = useState('');
  const byName = new Map<string, PropManifest>(
    fields
      ? fields.map((field) => [
          field.name,
          {
            name: field.name,
            type: field.type,
            // An untyped prop starts as text, the usual case.
            kind:
              field.type === 'function'
                ? 'unknown'
                : field.type === 'unknown'
                  ? 'string'
                  : field.type,
            optional: true,
          } as PropManifest,
        ])
      : manifest?.props.map((prop) => [prop.name, prop]),
  );
  const all = fields
    ? fields.map((field) => field.name)
    : orderPropNames(
        [
          ...new Set([
            ...(manifest?.props.map((prop) => prop.name) ?? []),
            ...Object.keys(node.props),
          ]),
        ].filter((name) => name !== 'children' || node.props[name] !== undefined),
        (name) => node.props[name] !== undefined,
        (name) => byName.get(name)?.optional === false,
      );
  const needle = query.trim().toLowerCase();
  const names = needle ? all.filter((name) => name.toLowerCase().includes(needle)) : all;

  if (all.length === 0) {
    return <p className="py-2 text-xs text-fg-muted">{i18n.t('editor.inspector.noProps')}</p>;
  }

  const set = (name: string, value: PropValue | undefined) =>
    onRun(setPropCommand(screenId, node, manifest, name, value));
  const convertTypes = (name: string, current: PropValueType) =>
    convertibleTypes(name, byName.get(name), manifest, pack, current);
  const convert = (name: string, target: PropValueType) => {
    const current = node.props[name];
    if (target === 'string') {
      onRun(convertPropToString(screenId, node.id, name, seedText(current, strings)));
      return;
    }
    const next = convertedValue(
      target,
      current,
      strings,
      byName.get(name),
      node.ref.component,
      pack,
    );
    if (next) set(name, next);
  };

  return (
    <>
      {all.length > FILTER_FROM && (
        <Input
          size="sm"
          type="search"
          className="mb-2"
          aria-label={i18n.t('editor.inspector.filterProps')}
          placeholder={i18n.t('editor.inspector.filterProps')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      )}
      <dl>
        {names.map((name) => {
          const value = node.props[name];
          const prop = byName.get(name);
          const isBlock =
            editable &&
            value?.type === 'literal' &&
            (Array.isArray(value.value) ||
              (isPlainObject(value.value) && (prop?.fields?.length ?? 0) > 0));
          const control = (() => {
            if (value === undefined) {
              const initial = prop
                ? fields
                  ? initialPropValue(
                      { ...prop, default: prop.kind === 'string' ? '' : undefined },
                      '',
                    )
                  : initialPropValue(prop, node.ref.component)
                : { type: 'literal' as const, value: '' };
              return editable ? (
                <IconButton
                  label={i18n.t('editor.inspector.setProp', { name })}
                  icon={<Plus size={12} />}
                  onClick={() => set(name, initial)}
                />
              ) : (
                <span className="text-2xs text-fg-subtle">{prop?.type ?? '—'}</span>
              );
            }
            if (!editable) return renderValue(value);
            switch (value.type) {
              case 'literal':
                return (
                  <LiteralControl
                    name={name}
                    prop={prop}
                    componentName={node.ref.component}
                    value={value}
                    onChange={(next) => set(name, next)}
                  />
                );
              case 'string':
                return (
                  <CommitInput
                    label={name}
                    value={strings[value.key] ?? ''}
                    onCommit={(text) => onRun(setString(value.key, text))}
                  />
                );
              case 'expression':
                // Edited as text and exported as is; the preview never evaluates it.
                return (
                  <CommitInput
                    mono
                    label={name}
                    value={value.code}
                    onCommit={(code) => set(name, { type: 'expression', code })}
                  />
                );
              case 'token': {
                const options = tokenOptions(pack);
                const found = options.findIndex(
                  (option) => option.group === value.group && option.name === value.name,
                );
                return (
                  <Select
                    aria-label={i18n.t('editor.inspector.pickToken', { name })}
                    value={found === -1 ? 'current' : String(found)}
                    onChange={(event) => {
                      const picked = options[Number(event.target.value)];
                      if (picked) set(name, { type: 'token', ...picked });
                    }}
                  >
                    {found === -1 && (
                      <option value="current">{`${value.group}.${value.name}`}</option>
                    )}
                    {options.map((option, index) => (
                      <option key={`${option.group}.${option.name}`} value={String(index)}>
                        {`${option.group}.${option.name}`}
                      </option>
                    ))}
                  </Select>
                );
              }
              case 'icon': {
                const names = pack?.icons?.names ?? [];
                const listId = `rnjb-icons-${node.id}-${name}`;
                return (
                  <>
                    <CommitInput
                      mono
                      label={i18n.t('editor.inspector.pickIcon', { name })}
                      value={value.name}
                      list={listId}
                      onCommit={(text) => {
                        const picked = text.trim();
                        if (names.length === 0 || names.includes(picked)) {
                          set(name, { type: 'icon', name: picked });
                        } else {
                          toast.error(i18n.t('editor.inspector.iconUnknown', { name: picked }));
                        }
                      }}
                    />
                    <datalist id={listId}>
                      {names.slice(0, 1000).map((option) => (
                        <option key={option} value={option} />
                      ))}
                    </datalist>
                  </>
                );
              }
              case 'binding':
                if (value.source === 'prop' && exposure) {
                  return (
                    <span className="flex min-w-0 items-center gap-1">
                      <span className="inline-flex h-6 min-w-0 items-center truncate rounded-sm bg-accent-subtle px-1.5 font-mono text-2xs text-accent-fg">
                        {`{${value.path}}`}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => exposure.onUnexpose(value.path)}
                      >
                        {i18n.t('editor.components.unexpose')}
                      </Button>
                    </span>
                  );
                }
                return renderValue(value);
              default:
                return renderValue(value);
            }
          })();
          const actions = editable && (
            <span className="flex">
              {(sources.length > 0 || exposure) && (
                <Menu>
                  <MenuTrigger asChild>
                    <IconButton
                      label={i18n.t('editor.inspector.connect', { name })}
                      icon={<Link2 size={12} />}
                    />
                  </MenuTrigger>
                  <MenuContent align="end">
                    {exposure && !(value?.type === 'binding' && value.source === 'prop') && (
                      <MenuItem onSelect={() => exposure.onExpose(name)}>
                        {i18n.t('editor.components.makeProp')}
                      </MenuItem>
                    )}
                    {sources.map((source) => (
                      <MenuItem key={source.label} onSelect={() => set(name, source.value)}>
                        {source.kind === 'hook' ? (
                          <Anchor size={12} aria-hidden />
                        ) : (
                          <ListChecks size={12} aria-hidden />
                        )}
                        <span className="font-mono">{source.label}</span>
                        <span className="text-fg-subtle">{source.origin}</span>
                      </MenuItem>
                    ))}
                  </MenuContent>
                </Menu>
              )}
              {value !== undefined && convertTypes(name, value.type).length > 0 && (
                <Menu>
                  <MenuTrigger asChild>
                    <IconButton
                      label={i18n.t('editor.inspector.changeType', { name })}
                      icon={<ArrowLeftRight size={12} />}
                    />
                  </MenuTrigger>
                  <MenuContent align="end">
                    {convertTypes(name, value.type).map((type) => (
                      <MenuItem key={type} onSelect={() => convert(name, type)}>
                        {i18n.t(`editor.valueTypes.${type}`)}
                      </MenuItem>
                    ))}
                  </MenuContent>
                </Menu>
              )}
              {value !== undefined && (
                <IconButton
                  label={i18n.t('editor.inspector.clearProp', { name })}
                  icon={<X size={12} />}
                  onClick={() => set(name, undefined)}
                />
              )}
            </span>
          );
          if (isBlock) {
            return (
              <div key={name} className="flex flex-col py-1">
                <div className="flex items-center justify-between gap-2">
                  <dt className="truncate font-mono text-2xs text-fg-muted" title={name}>
                    {name}
                  </dt>
                  {actions}
                </div>
                <dd className="min-w-0">{control}</dd>
              </div>
            );
          }
          return (
            <div key={name} className="grid grid-cols-[96px_1fr_auto] items-center gap-2 py-1">
              <dt className="truncate font-mono text-2xs text-fg-muted" title={name}>
                {name}
              </dt>
              <dd className="min-w-0">{control}</dd>
              {actions}
            </div>
          );
        })}
      </dl>
    </>
  );
}
