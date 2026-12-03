# Contributing

Keep the surface small. Changes should improve depth, interoperability, accessibility or performance without adding a framework, layout system, idle animation or runtime dependency to the CSS core.

1. Run `npm ci --ignore-scripts` and `npm run check`.
2. Run `npm run dev`. Compare low/air/high on white and dark backgrounds, with keyboard focus and reduced motion, at narrow and desktop widths.
3. Run `npm run build` and `npm pack --dry-run`. Keep demo assets and application code out of the package.
4. Include before/after screenshots for visual changes. Describe the browsers and dimensions actually tested.

Do not submit credentials, private instance data, proprietary Hi0 code or third-party assets without a compatible license. Font license notices must be retained when redistributing the demo.
