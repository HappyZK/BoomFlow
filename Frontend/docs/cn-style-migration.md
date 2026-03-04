# cn-* Style System Migration Guide

> BoomSkill Frontend: shadcn/ui v4 Style Switching System Migration

## Overview

This document describes how to migrate the BoomSkill Frontend project from **CVA inline Tailwind** to **cn-\* semantic class names**, enabling runtime style switching (Nova/Vega/Lyra/Maia/Mira) like the official shadcn/ui `/create` page.

**Official source reference:** `official-shadcn-create/apps/v4/`

---

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    globals.css (index.css)               │
│  @import style-nova.css layer(base)                     │
│  @import style-vega.css layer(base)                     │
│  @custom-variant style-nova (&:where(.style-nova *))    │
│  @custom-variant style-vega (&:where(.style-vega *))    │
└────────────────────────┬────────────────────────────────┘
                         │ CSS cascade
┌────────────────────────▼────────────────────────────────┐
│              Style CSS Files                             │
│  .style-nova { .cn-button { @apply h-8 ... } }         │
│  .style-vega { .cn-button { @apply h-9 ... } }         │
└────────────────────────┬────────────────────────────────┘
                         │ class matching
┌────────────────────────▼────────────────────────────────┐
│            UI Components (cn-* class names)              │
│  <button className="cn-button cn-button-variant-default │
│    cn-button-size-default ..." />                       │
│  (CVA maps variant → cn-* class name, not Tailwind)    │
└────────────────────────┬────────────────────────────────┘
                         │ triggered by
┌────────────────────────▼────────────────────────────────┐
│            StyleProvider (React Context)                  │
│  useLayoutEffect → body.classList.add("style-nova")     │
│  Persists to localStorage                                │
│  Style picker in Settings page                           │
└─────────────────────────────────────────────────────────┘
```

### Core Principle

Components only use **semantic class names** (`cn-button`, `cn-button-variant-default`).
Each style CSS file defines **different Tailwind utilities** for the same semantic class names.
Switching style = changing `body` class → CSS cascade selects the matching style file's rules.

---

## Component Conversion Pattern

### Before (CVA inline Tailwind)

```tsx
// button.tsx (current)
const buttonVariants = cva(
  "rounded-lg border border-transparent bg-clip-padding text-sm font-medium ...",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary/80",
        outline: "border-border bg-background hover:bg-muted ...",
      },
      size: {
        default: "h-8 gap-1.5 px-2.5 ...",
      },
    },
  }
)
```

### After (cn-* semantic class names)

```tsx
// button.tsx (migrated)
const buttonVariants = cva(
  "cn-button group/button inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-all outline-none select-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "cn-button-variant-default",
        outline: "cn-button-variant-outline",
        secondary: "cn-button-variant-secondary",
        ghost: "cn-button-variant-ghost",
        destructive: "cn-button-variant-destructive",
        link: "cn-button-variant-link",
      },
      size: {
        default: "cn-button-size-default",
        xs: "cn-button-size-xs",
        sm: "cn-button-size-sm",
        lg: "cn-button-size-lg",
        icon: "cn-button-size-icon",
        "icon-xs": "cn-button-size-icon-xs",
        "icon-sm": "cn-button-size-icon-sm",
        "icon-lg": "cn-button-size-icon-lg",
      },
    },
  }
)
```

### What stays in the component (structural)

- Layout: `inline-flex`, `items-center`, `justify-center`, `shrink-0`
- Behavior: `disabled:pointer-events-none`, `disabled:opacity-50`, `outline-none`, `select-none`
- SVG sizing: `[&_svg]:pointer-events-none`, `[&_svg]:shrink-0`
- Group: `group/button`

### What moves to style CSS (visual)

- Colors: `bg-primary`, `text-primary-foreground`, `hover:bg-muted`
- Borders: `border-border`, `rounded-lg`, `border-transparent`
- Spacing: `h-8`, `px-2.5`, `gap-1.5`
- Focus rings: `focus-visible:ring-ring/50`, `focus-visible:border-ring`
- Typography: `text-sm`, `font-medium`

---

## Files to Create / Modify

### New Files

| File | Description |
|------|-------------|
| `src/styles/style-nova.css` | Nova style definitions (compact, current default look) |
| `src/styles/style-vega.css` | Vega style definitions (classic, more spacious) |
| `src/components/style-provider.tsx` | StyleProvider context + useStyle hook |

### Modified Files

| File | Change |
|------|--------|
| `src/index.css` | Import style CSS + add custom-variants |
| `src/main.tsx` | Wrap app with `<StyleProvider>` |
| `src/components/ui/*.tsx` (23 files) | Replace inline Tailwind with cn-* classes |
| `src/features/boomskill/views/settings-view.tsx` | Add Style picker section |

---

## Step 1: Style CSS Files

### `src/styles/style-nova.css`

Extract from `official-shadcn-create/apps/v4/registry/styles/style-nova.css`.
Only include cn-* classes for the **23 components that exist in this project**.

**Components to include:**
accordion, alert, avatar, badge, button, button-group, card, checkbox, field,
input, input-group, item, kbd, label, radio-group, scroll-area, select,
separator, sonner, tabs, textarea, toggle, toggle-group

**Components to skip (no official cn-* equivalent, keep as-is):**
animated-theme-toggler, card-tilt, magic-card, morphing-text, progressive-blur

### `src/styles/style-vega.css`

Same structure as nova but with vega's spacing/radius/typography values.

Key differences (vega vs nova):

| Property | Vega | Nova |
|----------|------|------|
| Accordion trigger padding | `py-4` | `py-2.5` |
| Accordion content padding | `pb-4` | `pb-2.5` |
| Button default height | `h-9` | `h-8` |
| Button default padding | `px-2.5` | `px-2.5` |
| Input height | `h-9` | `h-8` |
| Card padding | `py-6` | `py-4` |
| Card gap | `gap-6` | `gap-4` |
| Card header padding | `px-6` | `px-4` |
| Border radius (accordion trigger) | `rounded-md` | `rounded-lg` |
| Alert padding | `px-4 py-3` | `px-2.5 py-2` |

---

## Step 2: Update `index.css`

Add after existing `@import` lines:

```css
@import "tailwindcss";
@import "tw-animate-css";
@import "shadcn/tailwind.css";

/* Style system */
@import "./styles/style-nova.css" layer(base);
@import "./styles/style-vega.css" layer(base);

@custom-variant style-nova (&:where(.style-nova *));
@custom-variant style-vega (&:where(.style-vega *));

@custom-variant dark (&:is(.dark *));
/* ... rest of existing CSS ... */
```

---

## Step 3: StyleProvider

### `src/components/style-provider.tsx`

```tsx
import { createContext, useContext, useLayoutEffect, useState } from "react"

type StyleName = "nova" | "vega"

interface StyleContextValue {
  style: StyleName
  setStyle: (style: StyleName) => void
}

const StyleContext = createContext<StyleContextValue>({
  style: "nova",
  setStyle: () => {},
})

const STORAGE_KEY = "boomskill-style"

export function StyleProvider({ children }: { children: React.ReactNode }) {
  const [style, setStyleState] = useState<StyleName>(() => {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved === "vega" ? "vega" : "nova"
  })

  const setStyle = (next: StyleName) => {
    setStyleState(next)
    localStorage.setItem(STORAGE_KEY, next)
  }

  useLayoutEffect(() => {
    const body = document.body
    body.classList.forEach((cls) => {
      if (cls.startsWith("style-")) body.classList.remove(cls)
    })
    body.classList.add(`style-${style}`)
  }, [style])

  return (
    <StyleContext.Provider value={{ style, setStyle }}>
      {children}
    </StyleContext.Provider>
  )
}

export const useStyle = () => useContext(StyleContext)
```

### Update `main.tsx`

```tsx
import { StyleProvider } from "@/components/style-provider"

// Wrap with StyleProvider
<ThemeProvider ...>
  <StyleProvider>
    <App />
    <Toaster />
  </StyleProvider>
</ThemeProvider>
```

---

## Step 4: Component Migration (23 components)

### Conversion rules per component

#### `button.tsx`

**Base class:** `cn-button` + structural Tailwind
**Variant classes:** `cn-button-variant-{default|outline|secondary|ghost|destructive|link}`
**Size classes:** `cn-button-size-{default|xs|sm|lg|icon|icon-xs|icon-sm|icon-lg}`

Component code change: Replace CVA variant values from inline Tailwind to cn-* class names.
Component structure (Slot, data-slot, data-variant, data-size): **unchanged**.

#### `input.tsx`

**Base class:** `cn-input` + structural Tailwind (`w-full min-w-0 outline-none file:... placeholder:...`)

All visual styling (borders, bg, height, radius, padding, focus ring) moves to style CSS.

#### `badge.tsx`

**Base class:** `cn-badge` + structural Tailwind
**Variant classes:** `cn-badge-variant-{default|secondary|destructive|outline|ghost|link}`

#### `alert.tsx`

**Base class:** `cn-alert` + structural Tailwind
**Variant classes:** `cn-alert-variant-{default|destructive}`
**Sub-elements:** `cn-alert-title`, `cn-alert-description`, `cn-alert-action`

#### `card.tsx`

**Sub-elements:** `cn-card`, `cn-card-header`, `cn-card-title`, `cn-card-description`, `cn-card-action`, `cn-card-content`, `cn-card-footer`

#### `accordion.tsx`

**Sub-elements:** `cn-accordion-item`, `cn-accordion-trigger`, `cn-accordion-content`, `cn-accordion-content-inner`

Note: Accordion trigger icon uses `data-slot="accordion-trigger-icon"` for styling via parent selector in CSS.

#### `checkbox.tsx`

**Base class:** `cn-checkbox` + structural Tailwind
**Indicator:** `cn-checkbox-indicator`

#### `radio-group.tsx`

**Base class:** `cn-radio-group`
**Item:** `cn-radio-group-item`
**Indicator:** `cn-radio-group-indicator`

#### `select.tsx`

**Sub-elements:** `cn-select-trigger`, `cn-select-content`, `cn-select-item`, `cn-select-label`, `cn-select-separator`, `cn-select-group`, `cn-select-scroll-button`

#### `tabs.tsx`

**Base class:** `cn-tabs`
**Sub-elements:** `cn-tabs-list`, `cn-tabs-list-variant-{default|line}`, `cn-tabs-trigger`, `cn-tabs-content`

#### `field.tsx`

**Sub-elements:** `cn-field`, `cn-field-orientation-{vertical|horizontal|responsive}`, `cn-field-set`, `cn-field-legend`, `cn-field-group`, `cn-field-label`, `cn-field-description`, `cn-field-error`, `cn-field-separator`, `cn-field-content`, `cn-field-title`

#### `item.tsx`

**Base class:** `cn-item` + structural Tailwind
**Variant classes:** `cn-item-variant-{default|outline|muted}`
**Size classes:** `cn-item-size-{default|sm|xs}`
**Sub-elements:** `cn-item-media`, `cn-item-media-variant-{default|icon|image}`, `cn-item-content`, `cn-item-title`, `cn-item-description`, `cn-item-actions`, `cn-item-header`, `cn-item-footer`

#### `input-group.tsx`

**Base class:** `cn-input-group`
**Sub-elements:** `cn-input-group-addon`, `cn-input-group-addon-align-{inline-start|inline-end|block-start|block-end}`, `cn-input-group-button`, `cn-input-group-button-size-{xs|sm|icon-xs|icon-sm}`, `cn-input-group-text`, `cn-input-group-input`, `cn-input-group-textarea`

#### `button-group.tsx`

**Base class:** `cn-button-group`
**Orientation:** `cn-button-group-orientation-{horizontal|vertical}`
**Sub-elements:** `cn-button-group-text`, `cn-button-group-separator`

#### `textarea.tsx`

**Base class:** `cn-textarea` + structural Tailwind

#### `label.tsx`

**Base class:** `cn-label`

#### `separator.tsx`

**Base class:** `cn-separator`

#### `scroll-area.tsx`

**Base class:** `cn-scroll-area`
**Sub-elements:** `cn-scroll-area-viewport`, `cn-scroll-area-scrollbar`, `cn-scroll-area-thumb`

#### `avatar.tsx`

**Sub-elements:** `cn-avatar`, `cn-avatar-image`, `cn-avatar-fallback`

#### `kbd.tsx`

**Base class:** `cn-kbd`
**Group:** `cn-kbd-group`

#### `sonner.tsx`

**Toast class:** `cn-toast` (already present in current code)

#### `toggle.tsx`

**Base class:** stays as CVA `toggleVariants` (official also uses CVA for toggle, no cn- prefix)
**No cn-* migration needed for this component.**

#### `toggle-group.tsx`

**Base class:** `cn-toggle-group`
**Item:** references `toggleVariants` from toggle.tsx

---

## Step 5: Settings Page Style Picker

Add a new FieldSet to `settings-view.tsx`:

```tsx
import { useStyle } from "@/components/style-provider"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"

// Inside SettingsView component:
const { style, setStyle } = useStyle()

// After SKILL Runner section:
<FieldSeparator />

<FieldSet>
  <FieldLegend variant="label">Appearance</FieldLegend>
  <FieldDescription>Choose a UI style preset.</FieldDescription>

  <RadioGroup value={style} onValueChange={(v) => setStyle(v as StyleName)}>
    <Field orientation="horizontal">
      <RadioGroupItem value="nova" id="style-nova" />
      <FieldLabel htmlFor="style-nova">
        <div>
          <div className="font-medium">Nova</div>
          <div className="text-xs text-muted-foreground">
            Compact layout with reduced padding.
          </div>
        </div>
      </FieldLabel>
    </Field>
    <Field orientation="horizontal">
      <RadioGroupItem value="vega" id="style-vega" />
      <FieldLabel htmlFor="style-vega">
        <div>
          <div className="font-medium">Vega</div>
          <div className="text-xs text-muted-foreground">
            Classic look with generous spacing.
          </div>
        </div>
      </FieldLabel>
    </Field>
  </RadioGroup>
</FieldSet>
```

---

## Step 6: Custom Components (No Migration)

These 5 components have no official cn-* equivalent and should remain unchanged:

| Component | Reason |
|-----------|--------|
| `animated-theme-toggler.tsx` | Custom View Transition API animation |
| `card-tilt.tsx` | Framer Motion 3D perspective effect |
| `magic-card.tsx` | Framer Motion gradient border animation |
| `morphing-text.tsx` | Text interpolation animation with requestAnimationFrame |
| `progressive-blur.tsx` | Layered progressive blur with backdrop-filter |

These components don't use variants that differ between styles, so they work fine without cn-* migration.

---

## Migration Checklist

- [ ] Create `src/styles/style-nova.css` with cn-* definitions for 23 components
- [ ] Create `src/styles/style-vega.css` with cn-* definitions for 23 components
- [ ] Update `src/index.css` to import style CSS + custom-variants
- [ ] Create `src/components/style-provider.tsx`
- [ ] Update `src/main.tsx` to wrap with `<StyleProvider>`
- [ ] Migrate `button.tsx` (CVA variants → cn-* class names)
- [ ] Migrate `input.tsx`
- [ ] Migrate `badge.tsx`
- [ ] Migrate `alert.tsx`
- [ ] Migrate `card.tsx`
- [ ] Migrate `accordion.tsx`
- [ ] Migrate `checkbox.tsx`
- [ ] Migrate `radio-group.tsx`
- [ ] Migrate `select.tsx`
- [ ] Migrate `tabs.tsx`
- [ ] Migrate `field.tsx`
- [ ] Migrate `item.tsx`
- [ ] Migrate `input-group.tsx`
- [ ] Migrate `button-group.tsx`
- [ ] Migrate `textarea.tsx`
- [ ] Migrate `label.tsx`
- [ ] Migrate `separator.tsx`
- [ ] Migrate `scroll-area.tsx`
- [ ] Migrate `avatar.tsx`
- [ ] Migrate `kbd.tsx`
- [ ] Migrate `sonner.tsx` (already has cn-toast)
- [ ] Verify `toggle.tsx` (no migration needed)
- [ ] Verify `toggle-group.tsx`
- [ ] Add Style picker to Settings page
- [ ] Test style switching: Nova ↔ Vega
- [ ] Verify all pages render correctly under both styles

---

## Key Differences Summary: Nova vs Vega

| Aspect | Nova (Compact) | Vega (Classic) |
|--------|---------------|----------------|
| **Philosophy** | Dense, reduced spacing | Spacious, familiar |
| **Button height** | h-8 (32px) | h-9 (36px) |
| **Input height** | h-8 (32px) | h-9 (36px) |
| **Card padding** | py-4, px-4 | py-6, px-6 |
| **Card gap** | gap-4 | gap-6 |
| **Accordion trigger** | py-2.5, rounded-lg | py-4, rounded-md |
| **Alert padding** | px-2.5 py-2 | px-4 py-3 |
| **Badge height** | h-5 | h-5 |
| **Overall feel** | Tight, efficient | Breathable, relaxed |

---

## Reference Files

| Resource | Path |
|----------|------|
| Official style-nova.css | `official-shadcn-create/apps/v4/registry/styles/style-nova.css` |
| Official style-vega.css | `official-shadcn-create/apps/v4/registry/styles/style-vega.css` |
| Official cn-* button | `official-shadcn-create/apps/v4/registry/bases/radix/ui/button.tsx` |
| Official cn-* input | `official-shadcn-create/apps/v4/registry/bases/radix/ui/input.tsx` |
| Official design-system-provider | `official-shadcn-create/apps/v4/app/(create)/components/design-system-provider.tsx` |
| Official styles metadata | `official-shadcn-create/apps/v4/registry/styles.tsx` |
