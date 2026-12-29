# Notploy CSS Design System

`@notploy/react` ships its own design system: tokens, light/dark themes, a
compiled stylesheet, and scoped component styles. Components are built with
Tailwind CSS v4 internally, but **consuming applications do not need Tailwind**.

## Design language

The visual identity is aligned with Microsoft Fluent 2 and Microsoft Teams.
All values are defined in the package tokens and in
`scripts/theme-generator/config.ts` (the single source of truth for semantic
color tokens).

| Area | Microsoft reference | Implementation |
| --- | --- | --- |
| Neutral colors | Fluent `grey` ramp | `--color-notploy-grey-*` |
| Brand colors | Fluent `brandTeams` ramp (`#5b5fc7` primary) | `--color-notploy-brand-*` |
| Status colors | Fluent shared colors (red, orange, yellow, green, teal, purple) | `--color-notploy-{orange,red,emerald,teal,purple}-*` |
| Typography | Fluent type ramp + Teams font stack (`Segoe UI`, system fallback) | `src/styles/tokens/typography.css` |
| Radius | Fluent border radius (2 / 4 / 6 / 8 / 12 / 16 / 24px, circular) | `src/styles/tokens/radius.css` |
| Elevation | Fluent `shadow2` → `shadow64` | `src/styles/tokens/shadows.css` |
| Motion | Fluent durations and curves | `src/styles/tokens/motion.css` |
| Spacing | Fluent 4px spacing ramp | `src/styles/tokens/spacing.css` |
| Charts | Fluent shared palette | `src/components/chart/Color.ts` |

References:

- Fluent 2 design tokens: <https://fluent2.microsoft.design/design-tokens>
- Fluent 2 color tokens: <https://fluent2.microsoft.design/color-tokens2>
- Fluent 2 typography: <https://fluent2.microsoft.design/typography>
- Fluent 2 elevation: <https://fluent2.microsoft.design/elevation>
- Fluent UI source tokens (colors, `brandTeams`, fonts, radius, durations,
  curves, shadows, Teams light/dark themes):
  <https://github.com/microsoft/fluentui/tree/master/packages/tokens/src>

## Quick start (no Tailwind required)

```tsx
// app entry point (Next.js root layout, Vite main.tsx, etc.)
import "@notploy/react/styles.css";
```

That single import contains:

- design tokens (`--color-notploy-*`, `--text-color-notploy-*`, spacing, radius,
  shadows, motion, z-index);
- light and dark themes driven by `data-notploy-mode`;
- base, accessibility and animation layers;
- every utility class used by the compiled components;
- component styles for portals, skeletons, code blocks, date pickers and
  scrollable navigation.

No Tailwind installation, Tailwind config, `@source` directive, or CSS rebuild
is required.

## CSS architecture

```text
src/styles/
├── index.css                  # compiled entry → dist/styles/styles.css
├── tokens.css                 # public token-only entry
├── tailwind.css               # raw entry for apps that already use Tailwind
├── core/
│   ├── reset.css              # scoped reset (never global html/body)
│   ├── base.css               # color-scheme, .notploy-root surface
│   ├── accessibility.css      # focus rings, cursor, sr-only, reduced motion
│   └── animations.css         # keyframes + animation utilities
├── tokens/
│   ├── colors.css             # palette primitives
│   ├── aliases.css            # background/surface/border/primary aliases
│   ├── typography.css         # families, sizes, weights, tracking
│   ├── spacing.css            # named spacing + control sizes
│   ├── radius.css
│   ├── shadows.css
│   ├── motion.css
│   └── z-index.css
├── themes/
│   ├── light.css              # explicit light-mode values (generated)
│   └── dark.css               # explicit dark-mode values (generated)
├── theme-notploy.css            # base semantic tokens (generated)
├── theme-fedramp.css          # optional FedRAMP theme (generated)
├── theme-kumo.css             # deprecated legacy aliases (generated)
├── components/                # non-utility component styles
├── utilities/                 # internal `notploy-` utilities
└── compat/kumo.css            # temporary `kumo-*` bridge
```

`scripts/theme-generator/config.ts` is the single source of truth for semantic
color tokens. Run `pnpm codegen:themes` after changing it.

## Public entry points

| Import                                       | Content                                       |
| -------------------------------------------- | --------------------------------------------- |
| `@notploy/react/styles.css`               | Everything (recommended, no Tailwind needed)  |
| `@notploy/react/tokens.css`               | Tokens only, no component styles or utilities |
| `@notploy/react/themes/light.css`         | Light-mode token values                       |
| `@notploy/react/themes/dark.css`          | Dark-mode token values                        |
| `@notploy/react/styles/tailwind`          | Raw Tailwind v4 entry (no preflight)          |
| `@notploy/react/styles/standalone`        | Deprecated alias of `styles.css`              |

All files are present in `dist/styles/` in the published package.

## Theming

### Light and dark mode

Set `data-notploy-mode` on `<html>` (or any subtree):

```html
<html data-notploy-mode="dark">
  <body>
    ...
  </body>
</html>
```

The legacy `data-mode="dark"` attribute is still supported.

### Applying the application surface

The library never resets `html` or `body`. To get the Notploy canvas,
foreground color and typography, opt in with the root class:

```tsx
<main className="notploy-root">{children}</main>
```

or `data-notploy-root` on an element.

### Optional themes

```html
<html data-notploy-theme="fedramp" data-notploy-mode="dark">
```

## Customizing tokens

Override any token after importing the stylesheet. No library file needs to be
edited:

```css
:root {
  --color-notploy-brand: #0f62fe;
  --color-notploy-brand-hover: #0043ce;
  --radius-notploy-lg: 0.625rem;
  --font-notploy-sans: "IBM Plex Sans", system-ui, sans-serif;
  --shadow-notploy-md: 0 4px 12px -2px rgb(0 0 0 / 0.12);
}
```

Because components consume semantic tokens only, the override propagates to
buttons, focus rings, links, badges, and every other component.

### Token reference

Color (`--color-notploy-*`):

`background`, `canvas`, `surface`, `surface-elevated`, `surface-muted`,
`base`, `elevated`, `recessed`, `tint`, `contrast`, `overlay`, `control`,
`interact`, `fill`, `fill-hover`, `border`, `border-subtle`, `line`,
`hairline`, `focus`, `brand`, `brand-hover`, `primary`, `secondary`, `info`,
`info-tint`, `success`, `success-tint`, `warning`, `warning-tint`, `danger`,
`danger-tint`, `disabled`, `shadow-edge`, `shadow-drop`, `arrow-edge`,
`arrow-stroke`.

Text (`--text-color-notploy-*`):

`foreground`, `default`, `strong`, `subtle`, `muted`, `inactive`,
`placeholder`, `disabled`, `inverse`, `brand`, `link`, `info`, `success`,
`warning`, `danger`.

Sizing and motion:

- `--spacing-notploy-{none,3xs,2xs,xs,sm,md,lg,xl,2xl,3xl}`
- `--spacing-notploy-control-{xs,sm,md,lg}`
- `--radius-notploy-{none,xs,sm,md,lg,xl,2xl,pill}`
- `--shadow-notploy-{none,xs,sm,md,lg,overlay}`
- `--motion-notploy-duration-*` and `--motion-notploy-ease-*`
- `--z-index-notploy-*`

## Next.js (App Router)

```tsx
// app/layout.tsx
import "@notploy/react/styles.css";

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-notploy-mode="light">
      <body className="notploy-root">{children}</body>
    </html>
  );
}
```

Portals (dialogs, popovers, tooltips, toasts) render into `document.body` and
are styled by the same stylesheet, including dark mode.

## Vite

```tsx
// src/main.tsx
import "@notploy/react/styles.css";
import { createRoot } from "react-dom/client";
import App from "./App";

createRoot(document.getElementById("root")!).render(<App />);
```

## Using the optional Tailwind pipeline

If the host app already uses Tailwind CSS v4 and wants the library's `@theme`
tokens (to reuse `bg-notploy-*` utilities in app code), import the raw entry
before `tailwindcss`:

```css
@source "../node_modules/@notploy/react/dist/**/*.{js,jsx,ts,tsx}";
@import "@notploy/react/styles/tailwind";
@import "tailwindcss";
```

This is optional. `styles.css` is enough for every component.

## Migration from `kumo-*`

| Before                          | After                              |
| ------------------------------- | ---------------------------------- |
| `--color-kumo-base`             | `--color-notploy-base`               |
| `--text-color-kumo-default`     | `--text-color-notploy-default`       |
| `bg-kumo-base`                  | `bg-notploy-base`                    |
| `text-kumo-subtle`              | `text-notploy-subtle`                |
| `[data-kumo-component]`         | `[data-notploy-component]`           |
| `data-mode="dark"`              | `data-notploy-mode="dark"` (supported) |
| `@notploy/kumo/styles`       | `@notploy/react/styles.css`     |
| `@notploy/kumo/styles/standalone` | `@notploy/react/styles.css` |

Compatibility is intentional and temporary:

- `kumo-*` variables alias `notploy-*` tokens (`theme-kumo.css` and
  `compat/kumo.css`);
- `[data-kumo-component]` / `[data-kumo-part]` still receive focus and cursor
  affordances;
- legacy CSS entry points (`/styles`, `/styles/tailwind`,
  `/styles/standalone`) still resolve.

Exported React identifiers (`KUMO_*` variant maps, `Kumo*` types) are kept
unchanged for API stability.

## Accessibility guarantees

- keyboard focus rings use `--color-notploy-focus` and stay visible even when the
  host app resets outlines;
- cursor affordances are scoped to library attributes;
- `prefers-reduced-motion` shortens or disables animations;
- `forced-colors` mode keeps focus visible;
- `.notploy-sr-only` provides a scoped screen-reader-only utility.

## Verifying a build

```bash
pnpm build      # compiles JS + CSS and validates CSS artifacts
pnpm test:unit  # includes tests/styles/css-system.test.ts
```
