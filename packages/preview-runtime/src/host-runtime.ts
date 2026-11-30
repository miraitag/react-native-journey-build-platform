import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactJsx from 'react/jsx-runtime';
import * as ReactNative from 'react-native-web';
import { createShims } from './shim-modules.ts';

/**
 * `Modal` of react-native-web draws in a portal on `document.body`, outside the node that owns
 * it: the editor could not measure, select or drop into a sheet or a dialog. Here it stays inside
 * its node, covering the screen like the real one.
 */
function InPlaceModal({
  visible = true,
  transparent,
  children,
}: {
  visible?: boolean;
  transparent?: boolean;
  children?: React.ReactNode;
}) {
  if (!visible) return null;
  return React.createElement(
    ReactNative.View,
    {
      dataSet: { rnjbModal: '' },
      style: {
        position: 'fixed' as 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        backgroundColor: transparent ? 'transparent' : '#ffffff',
      },
    },
    children,
  );
}

/** react-native-web as the preview hands it to the libraries and to the `react-native` pack. */
export const previewReactNative: Record<string, unknown> = { ...ReactNative, Modal: InPlaceModal };

/** Web stand-ins of the native modules (plan §7.4), shared by the bundles and the frame itself. */
export const previewShims = createShims(
  React as unknown as Parameters<typeof createShims>[0],
  previewReactNative,
);

/**
 * Runtime the compiled library bundles read from (`__rnjb`, see the local service's compiler):
 * React, react-native-web and the native-module shims (plan §7.4). A shim that is not here makes
 * the bundle fail to load, and its components render as placeholders ("approximate view").
 */
export function installHostRuntime(): void {
  (globalThis as Record<string, unknown>)['__rnjb'] = {
    React,
    ReactDOM,
    jsx: ReactJsx,
    ReactNative: previewReactNative,
    shims: previewShims,
  };
}

/** Evaluates a compiled bundle and returns its exports; throws when it cannot initialise. */
export function loadBundle(globalName: string, code: string): Record<string, unknown> {
  const script = document.createElement('script');
  script.textContent = code;
  document.head.append(script);
  script.remove();
  const exported = (globalThis as Record<string, unknown>)[globalName];
  if (exported === undefined || exported === null || typeof exported !== 'object') {
    throw new Error('The bundle exported nothing');
  }
  return exported as Record<string, unknown>;
}
