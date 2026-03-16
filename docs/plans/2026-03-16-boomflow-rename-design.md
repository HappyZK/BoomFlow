# BoomFlow Rename Design

**Date:** 2026-03-16

**Decision:** Perform a hard-cut project-wide rename to `BoomFlow` / `boomflow`.

**Approved Scope:**
- User-facing brand text, titles, docs, and asset references
- Frontend technical identifiers, file names, directory names, imports, globals, and storage keys
- Electron package metadata and app packaging identifiers
- Cadence Allegro / Capture bridge names, commands, temp directories, and script file names
- Backend Go module path and internal imports
- Repository paths whose names still include the legacy brand token

**Explicit Non-Goal:**
- No backward compatibility layer. Legacy names are removed rather than aliased.

**Execution Notes:**
- Work happens in the current workspace by user request rather than an isolated worktree.
- Existing uncommitted work was snapshotted first in commit `2c42dcd`.

**Verification Targets:**
- Search confirms no unintended legacy-brand leftovers
- Frontend production build passes
- Backend build/test passes
- Renamed filesystem paths still resolve from code and scripts
