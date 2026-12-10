# Float Surface

**Quiet depth, in CSS.** A white-on-white surface effect extracted from Hi0 Computer — contact shadows, broad diffuse shadows, and a barely visible edge.

![Float Surface preview](assets/preview.png)

CSS-first. An optional typed React component. No shaders, canvas, animation library, tracking, or remote assets. No continuous animation loop. MIT licensed.

## Run the demo

From this project directory, with Node.js 20 or newer:

```sh
npm run dev
```

Open **http://127.0.0.1:5206**. The demo needs no install and no backend. Change elevation, radius, shadow strength and shadow distance; toggle the theme and copy your settings. Use `PORT=5207 npm run dev` if needed.

## Use with plain HTML

Copy `src/style.css` into your project as `float-surface.css`:

```html
<link rel="stylesheet" href="./float-surface.css">

<article class="float-surface" data-float-elevation="air" data-float-lift>
  <h2>Your content, lifted.</h2>
  <button>Open</button>
</article>
```

The library does not set padding, dimensions, typography or layout. Keep those in your own stylesheet. Remove `data-float-lift` for a completely stationary surface. Interactive children retain their native semantics; the surface itself is not a button.

## Use with React

**Not yet published on npm.** `float-surface` is a provisional package name; registry availability has not been checked. Build and install a local package for now:

```sh
# In this project
npm ci --ignore-scripts
npm run check
npm pack

# In your consuming app; adjust the path
npm install /path/to/float-surface-0.1.0.tgz
```

```tsx
import { FloatingSurface } from 'float-surface';
import 'float-surface/style.css';

export function Example() {
  return (
    <FloatingSurface elevation="air" radius={20} lift className="my-card">
      <h2>Your content, lifted.</h2>
      <button>Open</button>
    </FloatingSurface>
  );
}
```

React is optional for CSS-only use. The wrapper supports React 18.2+ and 19, ordinary `div` attributes, inline styles, events and a forwarded ref. Its rendering has no browser API dependency. No automatic CSS injection: import the stylesheet explicitly.

### Props

| Prop | Default | Purpose |
| --- | --- | --- |
| `elevation` | `"air"` | `low`, `air`, or `high` |
| `radius` | `20` | Corner radius in pixels |
| `lift` | `false` | Opt into hover / focus-within lift |
| `theme` | inherited / light | Explicit `light` or `dark` surface |
| `className`, `style`, `ref`, HTML attributes | — | Passed to the root `div` |

### CSS API

| Setting | Default | Recommended range / values |
| --- | --- | --- |
| `data-float-elevation` | `air` | `low`, `air`, `high` |
| `data-float-lift` | absent | Add for optional interaction |
| `data-float-theme` | light | `light`, `dark`; on surface or ancestor |
| `--float-radius` | `20px` | Any nonnegative length |
| `--float-strength` | `1` | 0–1.8, shadow opacity multiplier |
| `--float-distance` | `1` | 0–1.5, diffuse shadow vertical offset multiplier |
| `--float-paper` / `--float-ink` | white / Ink | Surface and foreground |
| `--float-edge` | Ink at 3.5% | Fine edge color |
| `--float-shadow-rgb` | `26 48 69` | Space-separated RGB shadow tint |

Override variables **on the surface**, after the library stylesheet. They have local defaults and are not global design tokens.

```css
.my-card {
  padding: 28px;
  --float-radius: 24px;
  --float-strength: .85;
}
```

```html
<section data-float-theme="dark">
  <article class="float-surface">Dark surface</article>
  <article class="float-surface" data-float-theme="light">Light override</article>
</section>
```

Dark mode uses neutral charcoal (`#181818`) on a near-black demo canvas (`#0d0d0d`), stronger black shadows and a fine top rim. It does not tint the surface blue.

Themes are explicit; this library does not read or modify your application's theme. A surface's explicit theme overrides its nearest themed container.

## Design notes

- **Low:** close contact + diffuse 14px offset / 38px blur.
- **Air:** the original Hi0 Computer recipe: close contact + diffuse 28px offset / 76px blur.
- **High:** a stronger 36px offset / 84px blur for emphasis.
- White background and white card faces are intentional. Depth comes from shadows, not colored fills.
- Allow room around cards. An ancestor with `overflow: hidden` clips the diffuse shadow.
- Library CSS has no reset and does not impose a content design system.
- Optional lift uses a 4px CSS `translate`; pointer hover is restricted to fine hover devices. Keyboard focus inside the surface produces the same lift. `prefers-reduced-motion` removes lift displacement and transitions while retaining elevation.
- Shadows still cost paint. Profile dense grids and large animated surfaces on your actual devices; this is not a promise of zero GPU/CPU cost.

## Browser support and scope

Targets modern evergreen browsers with CSS custom properties, `rgb()` alpha calculations and the individual `translate` property. The demo additionally uses `:has()` for radio focus/selection. Older browsers / embedded webviews are not covered. No special fallback is provided for those browsers. A surface's shadow is decorative: content and controls remain semantic HTML.

## Development

```sh
npm ci --ignore-scripts
npm run check
npm run build
npm pack --dry-run
```

`dist/` contains ESM JavaScript, TypeScript declarations and the stylesheet. The package allowlist includes only those outputs and the license/readme/notice files. `npm run dev` is a loopback-only preview server; use a static host for a public demo, not this development server. There is no public deployment yet.

[中文说明](README.zh-CN.md) · [Contributing](CONTRIBUTING.md) · [License](LICENSE) · [Notices](THIRD_PARTY_NOTICES.md)

Built by **Rowtion / 1108 lab**, originally for [Hi0](https://hi0.app). [metal-fx](https://github.com/Jakubantalik/metal-fx) inspired the focused library + demo format; its implementation is not used.
