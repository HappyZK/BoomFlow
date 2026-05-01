# BoomFlow Frontend: shadcn v4 Radix Sync Plan

> Date: 2026-04-12
>
> Scope: `Frontend`
>
> Goal: Make BoomFlow's style system and `radix ui` component layer easier to sync with the official `shadcn-ui/ui` v4 implementation, so future upstream style and component updates can be migrated with low friction.

## Summary

This plan does not try to copy the full official `/create` page architecture.

It only targets the most cost-effective alignment path:

- Keep BoomFlow's existing app structure and settings UI.
- Keep runtime style switching via local state and `body` classes.
- Align the `src/components/ui` compatibility layer with official `apps/v4/registry/bases/radix/ui`.
- Align the `src/styles/style-*.css` files with official `apps/v4/registry/styles/style-*.css`.
- Isolate local customizations into a separate override layer so upstream files can be replaced wholesale later.

## Current State Snapshot

### Already aligned enough

- `src/index.css` already imports `style-*.css` and defines `@custom-variant style-*`.
- `src/components/style-provider.tsx` already applies `style-*` classes to `document.body`.
- Many existing UI components already follow the official semantic-class pattern:
  - `cn-button`
  - `cn-accordion-trigger`
  - `data-slot="button"`
  - `data-slot="accordion"`
- `src/features/boomflow/views/settings-view.tsx` already acts like a local customizer panel for style, font, icon library, and presets.

### Main gaps

- Local `src/components/ui` contains `30` files, while the official `radix ui` layer currently contains `56` files.
- Local `src/styles/style-*.css` files are not exact upstream mirrors anymore.
- `src/components/ui` mixes official-compatible UI components with local visual/effect components.
- `src/components/style-provider.tsx` uses a simplified state model and local preset config, which is fine for runtime use but should be restructured to be easier to sync.
- `src/components/ui/icons/icon-placeholder.tsx` does not yet fully match the icon prop surface commonly used by official v4 components.

### Missing official `radix ui` components

These are currently not present locally and are not part of the initial migration scope:

- `_registry`
- `alert-dialog`
- `aspect-ratio`
- `breadcrumb`
- `calendar`
- `carousel`
- `chart`
- `collapsible`
- `combobox`
- `command`
- `context-menu`
- `direction`
- `drawer`
- `dropdown-menu`
- `empty`
- `hover-card`
- `input-otp`
- `menubar`
- `native-select`
- `navigation-menu`
- `pagination`
- `popover`
- `resizable`
- `sheet`
- `sidebar`
- `skeleton`
- `slider`
- `spinner`
- `switch`
- `table`
- `tooltip`

## Target State

After this migration:

- `src/components/ui` is treated as a sync-friendly official compatibility layer.
- The six `style-*.css` files can be updated from upstream with minimal manual editing.
- Local visual adjustments live in `src/styles/boomflow-style-overrides.css`.
- Local-only visual/effect components no longer live under `src/components/ui`.
- Future upstream sync work is mostly:
  - pull official files
  - run a sync script
  - review a small patch set

## Non-Goals

This migration does not include:

- Rebuilding the official `/create` page.
- Adding iframe-based preview isolation.
- Switching to URL-based preset serialization.
- Introducing the official `base` dimension.
- Importing all missing official v4 components immediately.

## Work Packages

## P0: Required for Sync-Friendly Architecture

### Task 1: Clean the `ui` directory boundary

Files to touch:

- `src/components/ui/animated-theme-toggler.tsx`
- `src/components/ui/card-tilt.tsx`
- `src/components/ui/magic-card.tsx`
- `src/components/ui/morphing-text.tsx`
- `src/components/ui/progressive-blur.tsx`
- `src/features/boomflow/layout/app-header.tsx`

Action:

- Move non-official effect components out of `src/components/ui`.
- Recommended destination: `src/components/effects/`.
- Update imports accordingly.

Reason:

- `src/components/ui` must become a sync-friendly compatibility layer, not a mixed bag of official and local-only components.

Done when:

- `src/components/ui` no longer contains the five local-only effect components.
- `app-header.tsx` imports `AnimatedThemeToggler` from the new path.

Estimate:

- `0.5 day`

### Task 2: Introduce an override layer for local style patches

Files to touch:

- `src/index.css`
- `src/styles/boomflow-style-overrides.css`

Action:

- Create `src/styles/boomflow-style-overrides.css`.
- Import it at the end of `src/index.css`.
- Move any local style-specific patches out of `style-*.css` into this file.

Reason:

- The six upstream style files must become replaceable mirrors.

Done when:

- Local custom visual patches no longer require editing upstream mirror files directly.

Estimate:

- `0.5 day`

### Task 3: Clarify the source-of-truth contract

Files to touch:

- `components.json`
- `README.md`

Action:

- Decide whether `components.json` should stay as a CLI compatibility file or be partially aligned to the local sync track.
- Document the real sync source of truth:
  - official `apps/v4/registry/bases/radix/ui`
  - official `apps/v4/registry/styles`

Reason:

- New contributors should not assume `components.json` is the full source of truth for this architecture.

Done when:

- README clearly explains which files are mirrors and which are local.

Estimate:

- `0.25 day`

### Task 4: Replace the six local style files with upstream mirrors

Files to touch:

- `src/styles/style-nova.css`
- `src/styles/style-vega.css`
- `src/styles/style-lyra.css`
- `src/styles/style-maia.css`
- `src/styles/style-mira.css`
- `src/styles/style-luma.css`

Action:

- Replace each local file with the corresponding official file from `apps/v4/registry/styles`.

Reason:

- This is the highest-value alignment step.
- Future official style updates then become much easier to adopt.

Done when:

- These six files are either identical to upstream or only differ by clearly intentional mirror-safe adjustments.
- Any local patch is moved to `boomflow-style-overrides.css`.

Estimate:

- `0.5 to 1 day`

### Task 5: Sync the existing official-compatible UI subset

Files to touch:

- All official-compatible files currently inside `src/components/ui`
- Examples:
  - `src/components/ui/button.tsx`
  - `src/components/ui/accordion.tsx`
  - `src/components/ui/tabs.tsx`
  - `src/components/ui/input.tsx`
  - `src/components/ui/field.tsx`

Action:

- Align current local UI files with the corresponding official files under `apps/v4/registry/bases/radix/ui`.
- Allow only minimal local rewrites:
  - rewrite `cn` import to local `@/lib/utils`
  - rewrite `IconPlaceholder` import to the local path
  - preserve app-specific compatibility where needed

Reason:

- The component layer is already structurally close to upstream.
- This is a medium-effort, high-payoff step.

Done when:

- Existing official-compatible UI files can be treated as local mappings of the official `radix ui` source.

Estimate:

- `1 to 1.5 days`

### Task 6: Normalize the icon compatibility layer

Files to touch:

- `src/components/ui/icons/icon-placeholder.tsx`
- `src/components/style-provider.tsx`
- `src/features/boomflow/views/settings-view.tsx`

Action:

- `IconPlaceholder` prop support accepts the icon-name keys used by official v4 source:
  - `lucide`
  - `hugeicons`
  - `remixicon`
  - (`tabler` and `phosphor` were removed to reduce bundle size)
- Strip icon-name props before forwarding SVG props to avoid invalid DOM props.
- Update local preset definitions so their meaning matches official naming as closely as practical.

Reason:

- Directly copying official component files should not break because of icon prop mismatch.

Done when:

- Official component snippets using current `IconPlaceholder` conventions can compile locally with minimal edits.

Estimate:

- `0.5 to 1 day`

### Task 7: Split design-system config from provider runtime logic

Files to touch:

- `src/components/style-provider.tsx`
- New file: `src/components/design-system/config.ts`
- `src/features/boomflow/views/settings-view.tsx`

Action:

- Move these out of `style-provider.tsx`:
  - `STYLE_NAMES`
  - `FONT_OPTIONS`
  - `ICON_LIBRARY_OPTIONS`
  - `PRESETS`
  - related type helpers
- Keep `StyleProvider` focused on:
  - state
  - persistence
  - DOM side effects
  - context

Reason:

- Upstream-aligned config updates should not require editing runtime logic.

Done when:

- Style config is editable and syncable in one dedicated module.

Estimate:

- `0.5 day`

### Task 8: Add a repeatable sync script

Files to touch:

- `scripts/sync-shadcn-radix-v4.mjs`
- `package.json`

Action:

- Add a sync script that:
  - copies the six `style-*.css` files from official v4
  - copies the selected `radix ui` component files
  - rewrites official imports to local equivalents
- Add an npm script, for example:
  - `npm run sync:shadcn`

Reason:

- Sync must become a repeatable operation, not a manual one-off effort.

Done when:

- A contributor can run one command to perform the baseline upstream sync.

Estimate:

- `1 day`

### Task 9: Write maintenance instructions and acceptance steps

Files to touch:

- `README.md`
- Optional: `docs/shadcn-sync.md`

Action:

- Document:
  - upstream source paths
  - which files are mirrors
  - which files are local-only
  - expected sync flow
  - validation commands
- Recommended validation:
  - `npm run build`
  - `npm run lint`
  - manual smoke test on style/font/icon switching

Reason:

- The sync process should survive teammate changes and future context loss.

Done when:

- The project has a written, repeatable sync workflow.

Estimate:

- `0.25 to 0.5 day`

## P1: Recommended Follow-Up Work

These are useful later, but not required for the initial sync-friendly migration.

### Optional Task A: Add missing official components on demand

Strategy:

- Do not import all missing official components immediately.
- Only add them when business UI actually needs them.

Recommended first batch if needed later:

- `tooltip`
- `switch`
- `popover`
- `dropdown-menu`
- `sheet`
- `table`
- `command`
- `combobox`

### Optional Task B: Reserve future design-system fields

Suggested future fields:

- `radius`
- `theme`
- `baseColor`

Reason:

- These fields are common upstream dimensions and may become useful later without requiring a state model rewrite.

### Optional Task C: Separate sync-layer docs from historical migration docs

Current docs:

- `docs/cn-style-migration.md`

Suggested future direction:

- Keep that file as historical migration context.
- Treat this document as the active implementation plan.

## Recommended Execution Order

1. Move non-sync components out of `src/components/ui`.
2. Add `boomflow-style-overrides.css`.
3. Replace all six style mirror files.
4. Sync the existing official-compatible UI subset.
5. Normalize the icon compatibility layer.
6. Split config from provider runtime logic.
7. Add the sync script.
8. Document the maintenance workflow.

## Suggested Commit Breakdown

1. `chore(frontend): move local effect components out of ui sync layer`
2. `chore(frontend): add boomflow style override layer`
3. `chore(frontend): sync official v4 style mirror files`
4. `refactor(frontend): align local radix ui subset with official v4`
5. `refactor(frontend): normalize icon placeholder and preset config`
6. `chore(frontend): add shadcn radix sync script and maintenance docs`

## Acceptance Checklist

- `src/components/ui` only contains official-compatible sync-layer components.
- The six `style-*.css` files are upstream mirrors.
- Local style patches live in `src/styles/boomflow-style-overrides.css`.
- Existing official-compatible UI components are aligned with official `radix ui` source.
- `IconPlaceholder` accepts the official icon-name prop surface used by synced components.
- `StyleProvider` runtime logic is separated from design-system config constants.
- `npm run sync:shadcn` exists and is documented.
- `npm run build` passes.
- `npm run lint` passes.
- Style switching in `SettingsView` still works for:
  - style
  - font
  - icon library

## Estimated Total Effort

- P0 total: `3 to 5 person-days`
- P1 follow-up: `1 to 3 person-days`, depending on how many missing official components are later adopted

## Notes

- This plan intentionally chooses the `radix` track only.
- It does not attempt to copy the official `base` track.
- It also does not attempt to fully reproduce the official `create` route architecture.
- The purpose is update friendliness, not architectural mimicry for its own sake.
