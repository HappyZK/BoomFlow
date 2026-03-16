# BoomFlow Rename Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Complete the project-wide BoomFlow hard cut across code, assets, scripts, packaging, docs, and repository paths.

**Architecture:** Apply the rename in layers: metadata and string constants first, code/module identifiers second, filesystem paths third, then run search-based and build-based verification. Because the rename is global and tightly coupled, implementation proceeds as one controlled refactor rather than independent tasks.

**Tech Stack:** React, TypeScript, Vite, Electron, Go, Cadence SKILL/Tcl, PowerShell, git

---

### Task 1: Snapshot and Document

**Files:**
- Create: `docs/plans/2026-03-16-boomflow-rename-design.md`
- Create: `docs/plans/2026-03-16-boomflow-rename.md`

**Step 1: Record approved rename scope**

Write the approved hard-cut design and implementation notes.

**Step 2: Preserve the pre-rename state**

Run: `git add -A && git commit -m "chore: snapshot current state before boomflow rename"`

Expected: a clean rollback point exists before any rename edits.

### Task 2: Update Metadata and String Identifiers

**Files:**
- Modify: `Frontend/package.json`
- Modify: `Frontend/package-lock.json`
- Modify: `Frontend/index.html`
- Modify: `README.md`
- Modify: `Backend/go.mod`
- Modify: backend and Electron files found by repository search

**Step 1: Replace project metadata**

Rename package names, author text, descriptions, Electron `appId`, `productName`, resource paths, and Go module path to `BoomFlow` / `boomflow`.

**Step 2: Replace textual identifiers**

Update remaining project strings such as titles, docs references, storage keys, temp directories, bridge labels, and command prefixes.

### Task 3: Rename Code Identifiers and Paths

**Files:**
- Rename: the frontend feature tree from the legacy slug to `boomflow`
- Rename: the window typing file from the legacy slug to `boomflow-window.d.ts`
- Rename: Cadence bridge/script files and other legacy-slug path names found by search
- Modify: all importing or referencing files across repo

**Step 1: Rename frontend module paths**

Move the feature directory and related files to the `boomflow` slug, then repair all imports.

**Step 2: Rename API and global identifiers**

Replace legacy API/global names with `boomflowApi` and aligned BoomFlow type names.

**Step 3: Rename bridge scripts and command symbols**

Apply the new `boomflow_*` / `BoomFlow*` names inside Cadence SKILL/Tcl code and any experiment or helper scripts that reference those names.

### Task 4: Rename Remaining Filesystem Paths

**Files:**
- Rename any remaining tracked files/directories containing the legacy brand token

**Step 1: Sweep path names**

Rename any remaining repository file names and directories whose names still carry the old brand, excluding generated output.

**Step 2: Decide on repository root rename**

Rename the root folder itself only after all in-repo references are repaired and verification has passed.

### Task 5: Verify the Hard Cut

**Files:**
- Modify: only if verification exposes missed references

**Step 1: Search for leftovers**

Run repository-wide searches for legacy and new brand tokens and inspect any unexpected leftovers.

**Step 2: Verify frontend**

Run: `npm run build` in `Frontend`

Expected: successful production build.

**Step 3: Verify backend**

Run project-appropriate Go verification such as `go test ./...` in `Backend`

Expected: success after module path rename.

**Step 4: Review git diff**

Inspect the final diff to confirm the rename is complete and unrelated regressions were not introduced.
