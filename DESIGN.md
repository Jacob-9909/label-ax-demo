# Label Workspace Enterprise Design System

Enterprise slate-teal tone-on-tone design system for **라벨 작업실 (`label-ax-demo`)**, an Operate-mode internal web application for importing product lists, designing printable label templates, and generating A4 print-ready PDFs.

## 1. Visual Direction

- **Mode**: Operate (calm, scannable, dense where tables need it, restrained chrome).
- **Identity**: Corporate internal solution cyan-teal navigation rail (`#00a1b9` with `#0392a7` active pill and `#f7583a` alert dot) paired with clean white elevated panels on a neutral grey ground (`#f5f7f8`). All primary actions, focus rings, active tabs, and selection borders share one unified `#00a1b9` teal family.
- **Tone-on-Tone Principle**: Surfaces, hairlines, muted inks, and accents step smoothly in lightness and saturation along the corporate cyan-teal axis. Physical label paper inside the Template Studio stays pure white with dark ink in both light and dark modes so previews match PDF print output.
- **Elevation**: 1px hairline borders plus a subtle card shadow on panels; stronger ambient shadows reserved strictly for floating layers (dialogs, menus, popovers, toasts).

## 2. Color Tokens

### Light Mode (Default)

| Role | Token | Value | Notes |
| --- | --- | --- | --- |
| Ground | `--color-ground` | `#f5f7f8` | App canvas behind panels |
| Surface | `--color-surface` | `#ffffff` | Panels, dialogs, inputs, tables |
| Surface Sunken | `--color-surface-sunken` | `#f7f9fa` | Table headers, secondary areas |
| Surface Hover | `--color-surface-hover` | `#eef5f7` | Row and neutral control hover |
| Surface Inverse | `--color-surface-inverse` | `#102a31` | Dark executive KPI band, toasts, tooltips |
| Line | `--color-line` | `#dce3e6` | Standard panel and control border |
| Line Soft | `--color-line-soft` | `#eaefef` | Inner dividers and table rules |
| Line Strong | `--color-line-strong` | `#b8c5ca` | Hover borders, dashed dropzones |
| Ink | `--color-ink` | `#22292d` | Primary text |
| Ink Muted | `--color-ink-muted` | `#525e65` | Secondary copy, labels, headers |
| Ink Subtle | `--color-ink-subtle` | `#738087` | Captions, hints, metadata |
| Ink Inverse | `--color-ink-inverse` | `#ffffff` | Text on solid dark/accent fills |
| Brand Rail | `--color-brand` | `#00a1b9` | Corporate sidebar background |
| Brand Hover | `--color-brand-hover` | `#0396ac` | Rail item hover |
| Brand Current | `--color-brand-current` | `#0392a7` | Active workflow step/link on rail |
| Brand Ink | `--color-brand-ink` | `#ffffff` | Primary text on rail |
| Brand Muted | `--color-brand-muted` | `#ccecf1` | Inactive icon strokes on rail |
| Brand Line | `--color-brand-line` | `rgb(255 255 255 / 0.2)` | Dividers inside rail |
| Brand Accent | `--color-brand-accent` | `#29cbe0` | Highlights on dark hero/inverse surfaces |
| Accent | `--color-accent` | `#008ca3` | Primary buttons, active indicators |
| Accent Hover | `--color-accent-hover` | `#00798d` | Primary hover |
| Accent Pressed | `--color-accent-pressed` | `#006677` | Primary active |
| Accent Soft | `--color-accent-soft` | `#e6f6f9` | Tonal buttons, active rows |
| Accent Tonal Hover | `--color-accent-tonal-hover` | `#d0eef4` | Tonal button hover |
| Accent Line | `--color-accent-line` | `#8ad6e3` | Soft accent border |
| Accent Ink | `--color-accent-ink` | `#006c7e` | Text on soft accent fill |
| Focus Ring | `--color-focus-ring` | `#00a1b9` | Keyboard focus outline |
| Selected Border | `--color-selected-border` | `#00a1b9` | Unified teal selection border |
| Selected Bg | `--color-selected-bg` | `#e6f6f9` | Unified teal selection surface |
| Selected Ink | `--color-selected-ink` | `#006c7e` | Unified teal selection text |
| Danger | `--color-danger` | `#b42318` | Text and soft alerts |
| Danger Hover | `--color-danger-hover` | `#8f1c13` | Danger hover |
| Danger Solid | `--color-danger-solid` | `#b42318` | Solid destructive button fill |
| Danger Solid Hover | `--color-danger-solid-hover` | `#8f1c13` | Solid destructive button hover |
| Danger Soft | `--color-danger-soft` | `#fef1f0` | Danger tinted fill |
| Danger Line | `--color-danger-line` | `#f5c2bd` | Danger border |
| Warning | `--color-warning` | `#8a5300` | Warning text |
| Warning Soft | `--color-warning-soft` | `#fff5e0` | Warning tinted fill |
| Warning Line | `--color-warning-line` | `#f3d595` | Warning border |
| Success | `--color-success` | `#0a6b47` | Success text |
| Success Soft | `--color-success-soft` | `#e9f8f0` | Success tinted fill |
| Success Line | `--color-success-line` | `#a9dfc4` | Success border |
| Info | `--color-info` | `#1f4f9a` | Info text |
| Info Soft | `--color-info-soft` | `#edf3fd` | Info tinted fill |
| Info Line | `--color-info-line` | `#bcd0f2` | Info border |
| Live | `--color-live` | `#f7583a` | Corporate coral-red notification dot |
| Connected | `--color-connected` | `#16a34a` | Connected status indicator |

### Dark Mode (Deep `#00a1b9`-Hue Slate-Teal)

Both `:root[data-theme="dark"]` and `@media (prefers-color-scheme: dark)` (`:root:not([data-theme="light"])`) stay strictly identical.

| Role | Token | Value |
| --- | --- | --- |
| Ground | `--color-ground` | `#0c1215` |
| Surface | `--color-surface` | `#131b20` |
| Surface Sunken | `--color-surface-sunken` | `#1a242b` |
| Surface Hover | `--color-surface-hover` | `#212e37` |
| Surface Inverse | `--color-surface-inverse` | `#1a262d` |
| Line | `--color-line` | `#293841` |
| Line Soft | `--color-line-soft` | `#1f2b33` |
| Line Strong | `--color-line-strong` | `#3e515d` |
| Ink | `--color-ink` | `#e7f0f3` |
| Ink Muted | `--color-ink-muted` | `#9cb0b9` |
| Ink Subtle | `--color-ink-subtle` | `#788d97` |
| Brand Rail | `--color-brand` | `#0b242c` |
| Brand Hover | `--color-brand-hover` | `#113440` |
| Brand Current | `--color-brand-current` | `#007d91` |
| Brand Ink | `--color-brand-ink` | `#eef7f9` |
| Brand Muted | `--color-brand-muted` | `#93bcc6` |
| Brand Line | `--color-brand-line` | `rgb(255 255 255 / 0.1)` |
| Brand Accent | `--color-brand-accent` | `#29cbe0` |
| Accent | `--color-accent` | `#00a1b9` |
| Accent Hover | `--color-accent-hover` | `#14b2ca` |
| Accent Pressed | `--color-accent-pressed` | `#00889d` |
| Accent Soft | `--color-accent-soft` | `#0f2c33` |
| Accent Tonal Hover | `--color-accent-tonal-hover` | `#153c45` |
| Accent Line | `--color-accent-line` | `#1d6474` |
| Accent Ink | `--color-accent-ink` | `#6ee0f0` |
| Focus Ring | `--color-focus-ring` | `#29cbe0` |
| Selected Border | `--color-selected-border` | `#00a1b9` |
| Selected Bg | `--color-selected-bg` | `#0f2c33` |
| Selected Ink | `--color-selected-ink` | `#6ee0f0` |
| Danger Solid | `--color-danger-solid` | `#c82820` |
| Danger Solid Hover | `--color-danger-solid-hover` | `#dc352d` |
| Live | `--color-live` | `#f7583a` |

All status text on soft fills meets WCAG AA 4.5:1 contrast.

## 3. Typography & Vertical Rhythm

- **Primary Font**: `"Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "Segoe UI", "Malgun Gothic", DemoHangul, sans-serif`
- **Monospace Font**: `ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`
- **Fixed Type Scale**:
  - `--text-2xs`: `11px` (micro captions, kbd, compact counts)
  - `--text-xs`: `12px` (table headers, metadata, hints, badges)
  - `--text-sm`: `13px` (buttons, inputs, table cells, secondary body)
  - `--text-md`: `14px` (default body, tabs, dialog copy)
  - `--text-lg`: `16px` (panel titles, card headings, metrics)
  - `--text-xl`: `19px` (section titles)
  - `--text-2xl`: `23px` (page titles, KPI values)
  - `--text-3xl`: `28px` (guide hero heading, forecast figure)
- **Standard Weights**: `--weight-regular: 400`, `--weight-medium: 500`, `--weight-semibold: 600`, `--weight-bold: 700`
- **Line Heights (tuned for Korean legibility)**:
  - `--leading-none: 1.15` (buttons, badges)
  - `--leading-tight: 1.3` (headings)
  - `--leading-snug: 1.42` (table cells, form labels, compact cards)
  - `--leading-normal: 1.55` (body copy, notices)
  - `--leading-relaxed: 1.65` (long prose, guides, welcome intro)
- **Numeric Style**: `font-variant-numeric: tabular-nums` on quantities, dates, KPIs, IDs, and prices.

## 4. Spacing, Shape & Elevation

- **4px Grid**: `--space-1: 4px`, `--space-2: 8px`, `--space-3: 12px`, `--space-4: 16px`, `--space-5: 20px`, `--space-6: 24px`, `--space-7: 32px`, `--space-8: 40px`, `--space-9: 56px`
- **Radii**: `--radius-xs: 4px`, `--radius-sm: 6px`, `--radius-md: 8px`, `--radius-lg: 12px`, `--radius-pill: 999px`
- **Layout Dimensions**:
  - `--sidebar-width: 216px`
  - `--sidebar-collapsed-width: 68px`
  - `--header-height: 56px`
  - `--control-height: 36px`
  - `--control-height-sm: 30px`
  - `--page-max: 1520px`
  - `--page-gutter: clamp(16px, 2.2vw, 32px)`
- **Shadows**:
  - `--shadow-card`: `0 1px 2px rgb(11 32 40 / 0.05)` (light), `0 1px 3px rgb(0 0 0 / 0.28)` (dark)
  - `--shadow-menu`: `0 6px 16px -4px rgb(11 32 40 / 0.16), 0 2px 4px -1px rgb(11 32 40 / 0.08)`
  - `--shadow-dialog`: `0 24px 48px -12px rgb(11 32 40 / 0.32)`
  - `--shadow-drag`: `0 10px 24px -6px rgb(11 32 40 / 0.28)`

## 5. Icon System

- **Library**: `@tabler/icons-react` exclusively across all screens.
- **Stroke Weight**: `1.75` globally. Only `14px` checkmarks inside solid status circles (`SelectableCard`, `Stepper`) use `stroke={2.2}`.
- **Size Ladder**:
  - `14px`: inline external links, search/warning indicators, compact close controls
  - `16px`: buttons, link buttons, inputs, notices, toasts, studio ribbon/bar/inspector/library tools
  - `20px`: desktop sidebar navigation icons, section titles, panel headings
  - `24px`: page-title icons, empty states
  - `32px`: drag-and-drop upload hero icons
- **Sidebar Alignment**: Every visible desktop sidebar icon and numbered step circle shares a `20px` box centered at `34px` from the left edge in both expanded (`216px`) and collapsed (`68px`) states.

## 6. Responsive Breakpoints

- **Wide Desktop (`>= 1200px`)**: Full `216px` deep petroleum-teal sidebar, 5-column admin KPI band, full studio ribbon inline.
- **Tablet / Compact Desktop (`901px` to `1199px`)**: Collapsible sidebar rail, 3-column admin KPI band, 2-column account forms, studio ribbon adaptive disclosure.
- **Mobile Shell (`<= 900px`)**: Top compact light/dark surface header (`< 90px`) with horizontally scrollable 4-step workflow bar.
- **Small Mobile (`<= 760px`, `<= 520px`, `<= 420px`)**: Stacked card tables, 44px minimum touch targets on primary controls, `flow-number` circles hidden at `<= 420px` for breathing room.

## 7. Components & Patterns

- **Buttons**: `.btn`, `.btn-primary`, `.btn-tonal`, `.btn-outlined`, `.btn-quiet`, `.btn-danger`, `.btn-danger-outline`, `.btn-sm`, `.btn-icon`, `.link-button`.
- **Navigation**: Deep petroleum-teal vertical rail with collapsible icon-only mode, subtle translucent workflow step tray, and hairline section dividers.
- **Data Tables**: Sticky sunken header, crisp horizontal rules, tabular numerals, hover tint, and responsive card collapse on narrow screens.
- **Overlays**: Native `<dialog>` with backdrop blur, focus trapping, Escape dismissal, and crisp ambient elevation.
- **Feedback**: Inline `.notice`, status `.badge`, floating bottom `.app-toast` with optional undo action and timer bar.
