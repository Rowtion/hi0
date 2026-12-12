import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import React, { createRef, isValidElement, type CSSProperties, type ReactElement, type ReactNode, type Ref } from 'react';
import { FloatingSurface, type FloatingSurfaceProps } from '../src/index.tsx';

/**
 * Evaluates a `forwardRef` component into its concrete host ReactElement (`<div>`),
 * invoking any forwarded object or callback `ref` with `mockNode` when provided.
 */
function renderFloatingSurfaceElement(
  props: FloatingSurfaceProps & { ref?: Ref<HTMLDivElement> },
  mockNode: HTMLDivElement | null = null,
): ReactElement<Record<string, unknown>> {
  const element = React.createElement(FloatingSurface, props);
  const forwardRefType = element.type as unknown as {
    render: (p: Omit<FloatingSurfaceProps, 'ref'>, r: Ref<HTMLDivElement> | null) => ReactElement<Record<string, unknown>>;
  };
  assert.equal(typeof forwardRefType.render, 'function', 'FloatingSurface must be a forwardRef component');

  const { ref: propRef, ...restProps } = element.props as FloatingSurfaceProps & { ref?: Ref<HTMLDivElement> };
  const resolvedRef = (propRef ?? (element as unknown as { ref?: Ref<HTMLDivElement> }).ref ?? null) as Ref<HTMLDivElement> | null;
  const hostEl = forwardRefType.render(restProps, resolvedRef);

  assert.ok(isValidElement(hostEl), 'FloatingSurface render output must be a valid ReactElement');
  assert.equal(hostEl.type, 'div');

  const attachedRef = ((hostEl.props as { ref?: Ref<HTMLDivElement> }).ref ??
    (hostEl as unknown as { ref?: Ref<HTMLDivElement> }).ref ??
    null) as Ref<HTMLDivElement> | null;

  if (mockNode !== null && attachedRef !== null) {
    if (typeof attachedRef === 'function') {
      attachedRef(mockNode);
    } else if (typeof attachedRef === 'object' && 'current' in attachedRef) {
      (attachedRef as { current: HTMLDivElement | null }).current = mockNode;
    }
  }

  return hostEl;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function serializeStyle(style: CSSProperties | undefined): string {
  if (!style) return '';
  const parts: string[] = [];
  for (const [key, value] of Object.entries(style)) {
    if (value === undefined || value === null || value === '') continue;
    const cssProp = key.startsWith('--') ? key : key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
    parts.push(`${cssProp}:${String(value)}`);
  }
  return parts.join(';');
}

function serializeNode(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return escapeHtml(String(node));
  if (Array.isArray(node)) return node.map(serializeNode).join('');
  if (!isValidElement(node)) return '';

  const tag = String(node.type);
  const props = node.props as Record<string, unknown>;
  const attrs: string[] = [];

  for (const [key, val] of Object.entries(props)) {
    if (key === 'children' || key === 'ref' || val === undefined || val === null || val === false) continue;
    if (key === 'className') {
      attrs.push(`class="${escapeHtml(String(val))}"`);
    } else if (key === 'style') {
      const css = serializeStyle(val as CSSProperties);
      if (css) attrs.push(`style="${escapeHtml(css)}"`);
    } else if (key === 'tabIndex') {
      attrs.push(`tabindex="${escapeHtml(String(val))}"`);
    } else if (val === true || val === '') {
      attrs.push(`${key}=""`);
    } else {
      attrs.push(`${key}="${escapeHtml(String(val))}"`);
    }
  }

  const open = attrs.length > 0 ? `<${tag} ${attrs.join(' ')}>` : `<${tag}>`;
  return `${open}${serializeNode(props.children as ReactNode)}</${tag}>`;
}

function renderToMarkup(props: FloatingSurfaceProps & { ref?: Ref<HTMLDivElement> }): string {
  return serializeNode(renderFloatingSurfaceElement(props));
}

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = Number.parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function contrastRatio(hexA: string, hexB: string): number {
  const lum = (hex: string) => {
    const [r, g, b] = parseHex(hex).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const l1 = lum(hexA);
  const l2 = lum(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test('FloatingSurface renders default air elevation without extraneous theme, lift, or inline radius', () => {
  const el = renderFloatingSurfaceElement({ children: 'Quiet card' });
  assert.equal(el.props.className, 'float-surface');
  assert.equal(el.props['data-float-elevation'], 'air');
  assert.equal(el.props['data-float-theme'], undefined);
  assert.equal(el.props['data-float-lift'], undefined);
  assert.deepEqual(el.props.style, {});

  const html = renderToMarkup({ children: 'Quiet card' });
  assert.equal(html, '<div class="float-surface" data-float-elevation="air">Quiet card</div>');
});

test('FloatingSurface maps elevation, theme, and lift DOM data attributes accurately', () => {
  for (const elevation of ['low', 'air', 'high'] as const) {
    const el = renderFloatingSurfaceElement({ elevation });
    assert.equal(el.props['data-float-elevation'], elevation);
  }

  const darkLifted = renderToMarkup({
    elevation: 'high',
    theme: 'dark',
    lift: true,
    children: 'Abyss card',
  });
  assert.match(darkLifted, /data-float-elevation="high"/);
  assert.match(darkLifted, /data-float-theme="dark"/);
  assert.match(darkLifted, /data-float-lift=""/);

  const lightStatic = renderFloatingSurfaceElement({
    elevation: 'low',
    theme: 'light',
    lift: false,
  });
  assert.equal(lightStatic.props['data-float-theme'], 'light');
  assert.equal(lightStatic.props['data-float-lift'], undefined);
});

test('FloatingSurface sets --float-radius and clamps negative radius values to 0px', () => {
  const positive = renderFloatingSurfaceElement({ radius: 16 });
  assert.deepEqual(positive.props.style, { '--float-radius': '16px' });

  const zero = renderFloatingSurfaceElement({ radius: 0 });
  assert.deepEqual(zero.props.style, { '--float-radius': '0px' });

  const clampedSmall = renderFloatingSurfaceElement({ radius: -1 });
  assert.deepEqual(clampedSmall.props.style, { '--float-radius': '0px' });

  const clampedLarge = renderFloatingSurfaceElement({ radius: -120 });
  assert.deepEqual(clampedLarge.props.style, { '--float-radius': '0px' });
});

test('FloatingSurface merges custom className, inline style, and arbitrary HTML attributes cleanly', () => {
  const el = renderFloatingSurfaceElement({
    id: 'inspector-card',
    role: 'region',
    'aria-label': 'Surface preview',
    className: '  inspector-surface   is-active  ',
    radius: 12,
    style: { maxWidth: '360px', opacity: 0.98 },
    children: React.createElement('span', null, 'Body'),
  });

  assert.equal(el.props.className, 'float-surface inspector-surface   is-active');
  assert.equal(el.props.id, 'inspector-card');
  assert.equal(el.props.role, 'region');
  assert.equal(el.props['aria-label'], 'Surface preview');
  assert.deepEqual(el.props.style, {
    '--float-radius': '12px',
    maxWidth: '360px',
    opacity: 0.98,
  });

  // Explicit --float-radius in style overrides the radius prop
  const overridden = renderFloatingSurfaceElement({
    radius: 20,
    style: { '--float-radius': '8px' } as CSSProperties,
  });
  assert.deepEqual(overridden.props.style, { '--float-radius': '8px' });
});

test('FloatingSurface forwards both object refs and callback refs to the underlying div', () => {
  const fakeDiv = { tagName: 'DIV', dataset: {} } as unknown as HTMLDivElement;

  const objectRef = createRef<HTMLDivElement>();
  renderFloatingSurfaceElement({ ref: objectRef, elevation: 'low' }, fakeDiv);
  assert.equal(objectRef.current, fakeDiv);

  let callbackCaptured: HTMLDivElement | null = null;
  renderFloatingSurfaceElement(
    {
      ref: (node) => {
        callbackCaptured = node;
      },
      elevation: 'high',
    },
    fakeDiv,
  );
  assert.equal(callbackCaptured, fakeDiv);
});

test('style.css aligns with Cloud & Abyss v2.2 canonical --hi0-* fallback tokens and WCAG AA contrast', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

  // Zero legacy pre-Cloud cold-blue ink/shadow/border remnants
  assert.doesNotMatch(css, /#1A2B3C/i, 'Legacy cold-blue ink #1A2B3C must not remain in style.css');
  assert.doesNotMatch(css, /26\s+48\s+69/, 'Legacy cold-blue shadow/border RGB 26 48 69 must not remain in style.css');
  assert.doesNotMatch(css, /backdrop-filter\s*:/i, 'Cloud & Abyss matte surfaces forbid backdrop-filter blur');

  // Canonical Cloud & Abyss v2.2 --hi0-* token references and fallbacks
  assert.match(css, /--hi0-card/);
  assert.match(css, /--hi0-ink/);
  assert.match(css, /--hi0-border/);
  assert.match(css, /--hi0-rim/);
  assert.match(css, /#FFFFFF/i);
  assert.match(css, /#0B0E13/i);
  assert.match(css, /#1C1F26/i);
  assert.match(css, /#EAF0F7/i);
  assert.match(css, /rgba\(17,\s*19,\s*24,\s*0\.085\)/);
  assert.match(css, /rgba\(196,\s*226,\s*248,\s*0\.08\)/);

  // WCAG AA >= 4.5:1 contrast on both Cloud and Abyss surface pairs
  assert.ok(contrastRatio('#1C1F26', '#FFFFFF') >= 4.5);
  assert.ok(contrastRatio('#EAF0F7', '#0B0E13') >= 4.5);
});
