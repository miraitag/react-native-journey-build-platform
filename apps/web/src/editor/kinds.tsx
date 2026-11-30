import { cx } from '@rnjb/ui';

/**
 * What a piece of screen logic is. Each kind keeps one shape and one colour in every panel, so a
 * hook result in Layers looks like the same thing in Hooks and in Logic.
 */
export type Kind = 'value' | 'effect' | 'form' | 'nav' | 'model' | 'code' | 'component';

export const KIND_TEXT: Record<Kind, string> = {
  value: 'text-kind-value',
  effect: 'text-kind-effect',
  form: 'text-kind-form',
  nav: 'text-kind-nav',
  model: 'text-kind-model',
  code: 'text-kind-code',
  // Same colour as the model: a component is a reusable shape, like data.
  component: 'text-kind-model',
};

/** ● value · ◆ effect · ■ form · ▶ navigation · ▬ model · □ code · ◇ component. */
export function KindMark({
  kind,
  size = 8,
  className,
}: {
  kind: Kind;
  size?: number;
  className?: string;
}) {
  const shape = {
    value: <circle cx="5" cy="5" r="4" />,
    effect: <path d="M5 0.6 9.4 5 5 9.4 0.6 5Z" />,
    form: <rect x="1" y="1" width="8" height="8" rx="1.5" />,
    nav: <path d="M1.5 1 9 5 1.5 9Z" />,
    model: <rect x="0.5" y="3" width="9" height="4" rx="1" />,
    code: (
      <rect
        x="1.5"
        y="1.5"
        width="7"
        height="7"
        rx="1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    ),
    component: (
      <path
        d="M5 1 9 5 5 9 1 5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    ),
  }[kind];
  return (
    <svg
      aria-hidden
      viewBox="0 0 10 10"
      width={size}
      height={size}
      fill="currentColor"
      className={cx('shrink-0', KIND_TEXT[kind], className)}
    >
      {shape}
    </svg>
  );
}
