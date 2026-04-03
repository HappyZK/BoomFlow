# Library Creator Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a Library Creator tool to BoomFlow that generates Capture schematic symbols and Allegro footprints from part number search, AI recognition, or manual parameters.

**Architecture:** Three entry points (search, AI, manual) converge on a shared preview+generate step. Frontend wizard in React+Zustand, backend via SKILL/TCL bridges and Electron IPC. Nexar GraphQL API for online search, Claude/OpenAI vision for AI recognition.

**Tech Stack:** React 19, Zustand 5, TailwindCSS 4, shadcn, Electron 40, SKILL (Allegro), TCL (Capture), Nexar GraphQL API, Claude/OpenAI Vision API

---

## Phase 1: Foundation and Manual Library Creation

### Task 1: Register Tool and Add Types

**Files:**
- Modify: `Frontend/src/features/boomflow/constants.ts:52-116`
- Modify: `Frontend/src/features/boomflow/types.ts` (append)

**Step 1: Add tool to SKILL_TOOL_ITEMS**

In `constants.ts`, add after the `component-library` entry (line 115):

```typescript
{
  id: "library-creator",
  title: "Library Creator",
  description: "Create schematic symbols and PCB footprints from parameters, online search, or AI recognition.",
  tags: ["management", "schematic"],
  category: "allegro"
}
```

**Step 2: Add type definitions**

Append to `types.ts`:

```typescript
// ── Library Creator types ──

export type PinFunction =
  | "VCC"
  | "GND"
  | "IO"
  | "INPUT"
  | "OUTPUT"
  | "PASSIVE"
  | "NC"
  | "BIDIRECTIONAL"
  | "OPEN_COLLECTOR"
  | "OPEN_EMITTER"
  | "POWER";

export type PinSide = "left" | "right" | "top" | "bottom";

export type PackageFamily = "passive" | "ic";

export type PinArrangement = "dual" | "quad" | "grid" | "single";

export interface PinDefinition {
  pinNumber: string;
  pinName: string;
  pinFunction: PinFunction;
  side: PinSide;
}

export interface PackageTemplate {
  id: string;
  name: string;
  family: PackageFamily;
  pinArrangement: PinArrangement;
  defaultPinCount: number;
  bodyLengthMm: number;
  bodyWidthMm: number;
  padLengthMm: number;
  padWidthMm: number;
  pitchMm: number;
  padSpacingMm: number;
  silkMarginMm: number;
  courtyardMarginMm: number;
  hasExposedPad?: boolean;
  exposedPadLengthMm?: number;
  exposedPadWidthMm?: number;
}

export type LibraryCreatorEntry = "search" | "ai" | "manual";

export type LibraryCreatorStep =
  | "entry"
  | "package-select"
  | "dimensions"
  | "pin-definition"
  | "preview-generate";

export interface CreateFootprintPayload {
  packageType: string;
  pinArrangement: PinArrangement;
  partName: string;
  outputDir: string;
  bodyLengthMm: number;
  bodyWidthMm: number;
  padLengthMm: number;
  padWidthMm: number;
  pitchMm: number;
  padSpacingMm: number;
  pinCount: number;
  soldermaskExpansionMm: number;
  hasExposedPad: boolean;
  exposedPadLengthMm?: number;
  exposedPadWidthMm?: number;
  pins: Array<{ pinNumber: string; pinName: string }>;
}

export interface CreateFootprintResult extends BridgeCommandResult {
  filePath?: string;
  padFilePath?: string;
}

export interface CreateSymbolPayload {
  partName: string;
  outputPath: string;
  packageType: string;
  pinCount: number;
  pins: PinDefinition[];
}

export interface CreateSymbolResult extends BridgeCommandResult {
  filePath?: string;
}
```

**Step 3: Commit**

```bash
git add Frontend/src/features/boomflow/constants.ts Frontend/src/features/boomflow/types.ts
git commit -m "feat(library-creator): register tool and add type definitions"
```

---

### Task 2: Add API Bindings and IPC Preload

**Files:**
- Modify: `Frontend/src/features/boomflow/api/boomflow-api.ts`
- Modify: `Frontend/electron/preload.cjs`

**Step 1: Add API interface methods**

In `boomflow-api.ts`, add to the `BoomFlowApi` interface (before the `onLog` line 80):

```typescript
createFootprint: (value: CreateFootprintPayload) => Promise<CreateFootprintResult>;
createSymbol: (value: CreateSymbolPayload) => Promise<CreateSymbolResult>;
pickFile: () => Promise<string | null>;
```

Add imports at top:

```typescript
import type {
  // ... existing imports ...
  CreateFootprintPayload,
  CreateFootprintResult,
  CreateSymbolPayload,
  CreateSymbolResult,
} from "@/features/boomflow/types";
```

Add bindings to the `boomflowApi` object (before `onLog`):

```typescript
createFootprint: bindApiMethod<[CreateFootprintPayload], CreateFootprintResult>("createFootprint"),
createSymbol: bindApiMethod<[CreateSymbolPayload], CreateSymbolResult>("createSymbol"),
pickFile: bindApiMethod<[], string | null>("pickFile", { useFallback: true, fallbackValue: null }),
```

**Step 2: Add preload IPC methods**

In `preload.cjs`, add before the `onLog` line (around line 53):

```javascript
createFootprint: (payload) => invokeChecked("allegro:create-footprint", payload),
createSymbol: (payload) => invokeChecked("capture:create-symbol", payload),
pickFile: () => ipcRenderer.invoke("dialog:pick-file"),
```

**Step 3: Commit**

```bash
git add Frontend/src/features/boomflow/api/boomflow-api.ts Frontend/electron/preload.cjs
git commit -m "feat(library-creator): add API bindings and IPC preload methods"
```

---

### Task 3: Create Package Template Data

**Files:**
- Create: `Frontend/src/features/boomflow/data/package-templates.ts`

**Step 1: Create the data file**

```typescript
import type { PackageTemplate } from "@/features/boomflow/types";

// IPC-7351B Nominal density level dimensions (mm)
export const PASSIVE_TEMPLATES: PackageTemplate[] = [
  {
    id: "0201", name: "0201 (0603 Metric)", family: "passive",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 0.6, bodyWidthMm: 0.3,
    padLengthMm: 0.3, padWidthMm: 0.3,
    pitchMm: 0, padSpacingMm: 0.5,
    silkMarginMm: 0.1, courtyardMarginMm: 0.1
  },
  {
    id: "0402", name: "0402 (1005 Metric)", family: "passive",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 1.0, bodyWidthMm: 0.5,
    padLengthMm: 0.5, padWidthMm: 0.5,
    pitchMm: 0, padSpacingMm: 0.9,
    silkMarginMm: 0.1, courtyardMarginMm: 0.15
  },
  {
    id: "0603", name: "0603 (1608 Metric)", family: "passive",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 1.6, bodyWidthMm: 0.8,
    padLengthMm: 0.6, padWidthMm: 0.9,
    pitchMm: 0, padSpacingMm: 1.5,
    silkMarginMm: 0.1, courtyardMarginMm: 0.2
  },
  {
    id: "0805", name: "0805 (2012 Metric)", family: "passive",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 2.0, bodyWidthMm: 1.25,
    padLengthMm: 0.7, padWidthMm: 1.3,
    pitchMm: 0, padSpacingMm: 1.8,
    silkMarginMm: 0.1, courtyardMarginMm: 0.2
  },
  {
    id: "1206", name: "1206 (3216 Metric)", family: "passive",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 3.2, bodyWidthMm: 1.6,
    padLengthMm: 0.9, padWidthMm: 1.7,
    pitchMm: 0, padSpacingMm: 2.8,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "1210", name: "1210 (3225 Metric)", family: "passive",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 3.2, bodyWidthMm: 2.5,
    padLengthMm: 0.9, padWidthMm: 2.6,
    pitchMm: 0, padSpacingMm: 2.8,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "2010", name: "2010 (5025 Metric)", family: "passive",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 5.0, bodyWidthMm: 2.5,
    padLengthMm: 1.0, padWidthMm: 2.6,
    pitchMm: 0, padSpacingMm: 4.4,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "2512", name: "2512 (6332 Metric)", family: "passive",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 6.3, bodyWidthMm: 3.2,
    padLengthMm: 1.0, padWidthMm: 3.3,
    pitchMm: 0, padSpacingMm: 5.6,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  }
];

export const IC_TEMPLATES: PackageTemplate[] = [
  {
    id: "SOT-23", name: "SOT-23", family: "ic",
    pinArrangement: "dual", defaultPinCount: 3,
    bodyLengthMm: 2.9, bodyWidthMm: 1.3,
    padLengthMm: 0.6, padWidthMm: 0.7,
    pitchMm: 0.95, padSpacingMm: 2.2,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "SOT-223", name: "SOT-223", family: "ic",
    pinArrangement: "dual", defaultPinCount: 4,
    bodyLengthMm: 6.5, bodyWidthMm: 3.5,
    padLengthMm: 0.9, padWidthMm: 0.7,
    pitchMm: 2.3, padSpacingMm: 6.2,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "SOD-123", name: "SOD-123", family: "ic",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 2.68, bodyWidthMm: 1.17,
    padLengthMm: 0.6, padWidthMm: 0.9,
    pitchMm: 0, padSpacingMm: 2.4,
    silkMarginMm: 0.1, courtyardMarginMm: 0.2
  },
  {
    id: "SOP-8", name: "SOP-8 (SOIC-8)", family: "ic",
    pinArrangement: "dual", defaultPinCount: 8,
    bodyLengthMm: 4.9, bodyWidthMm: 3.9,
    padLengthMm: 1.2, padWidthMm: 0.6,
    pitchMm: 1.27, padSpacingMm: 5.4,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "SOP-16", name: "SOP-16 (SOIC-16)", family: "ic",
    pinArrangement: "dual", defaultPinCount: 16,
    bodyLengthMm: 9.9, bodyWidthMm: 3.9,
    padLengthMm: 1.2, padWidthMm: 0.6,
    pitchMm: 1.27, padSpacingMm: 5.4,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "SSOP-8", name: "SSOP-8", family: "ic",
    pinArrangement: "dual", defaultPinCount: 8,
    bodyLengthMm: 4.4, bodyWidthMm: 3.0,
    padLengthMm: 1.0, padWidthMm: 0.4,
    pitchMm: 0.65, padSpacingMm: 4.4,
    silkMarginMm: 0.15, courtyardMarginMm: 0.2
  },
  {
    id: "TSSOP-8", name: "TSSOP-8", family: "ic",
    pinArrangement: "dual", defaultPinCount: 8,
    bodyLengthMm: 3.0, bodyWidthMm: 4.4,
    padLengthMm: 1.0, padWidthMm: 0.3,
    pitchMm: 0.65, padSpacingMm: 5.7,
    silkMarginMm: 0.1, courtyardMarginMm: 0.2
  },
  {
    id: "TSSOP-20", name: "TSSOP-20", family: "ic",
    pinArrangement: "dual", defaultPinCount: 20,
    bodyLengthMm: 6.5, bodyWidthMm: 4.4,
    padLengthMm: 1.0, padWidthMm: 0.3,
    pitchMm: 0.65, padSpacingMm: 5.7,
    silkMarginMm: 0.1, courtyardMarginMm: 0.2
  },
  {
    id: "LQFP-48", name: "LQFP-48", family: "ic",
    pinArrangement: "quad", defaultPinCount: 48,
    bodyLengthMm: 7.0, bodyWidthMm: 7.0,
    padLengthMm: 1.5, padWidthMm: 0.3,
    pitchMm: 0.5, padSpacingMm: 8.4,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "LQFP-64", name: "LQFP-64", family: "ic",
    pinArrangement: "quad", defaultPinCount: 64,
    bodyLengthMm: 10.0, bodyWidthMm: 10.0,
    padLengthMm: 1.5, padWidthMm: 0.3,
    pitchMm: 0.5, padSpacingMm: 11.4,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "QFN-16", name: "QFN-16", family: "ic",
    pinArrangement: "quad", defaultPinCount: 16,
    bodyLengthMm: 3.0, bodyWidthMm: 3.0,
    padLengthMm: 0.7, padWidthMm: 0.25,
    pitchMm: 0.5, padSpacingMm: 2.8,
    silkMarginMm: 0.1, courtyardMarginMm: 0.2,
    hasExposedPad: true, exposedPadLengthMm: 1.7, exposedPadWidthMm: 1.7
  },
  {
    id: "QFN-32", name: "QFN-32", family: "ic",
    pinArrangement: "quad", defaultPinCount: 32,
    bodyLengthMm: 5.0, bodyWidthMm: 5.0,
    padLengthMm: 0.7, padWidthMm: 0.25,
    pitchMm: 0.5, padSpacingMm: 4.8,
    silkMarginMm: 0.1, courtyardMarginMm: 0.2,
    hasExposedPad: true, exposedPadLengthMm: 3.25, exposedPadWidthMm: 3.25
  },
  {
    id: "DFN-8", name: "DFN-8", family: "ic",
    pinArrangement: "dual", defaultPinCount: 8,
    bodyLengthMm: 3.0, bodyWidthMm: 3.0,
    padLengthMm: 0.7, padWidthMm: 0.3,
    pitchMm: 0.5, padSpacingMm: 2.8,
    silkMarginMm: 0.1, courtyardMarginMm: 0.2,
    hasExposedPad: true, exposedPadLengthMm: 1.65, exposedPadWidthMm: 2.38
  },
  {
    id: "BGA-256", name: "BGA-256 (1.0mm pitch)", family: "ic",
    pinArrangement: "grid", defaultPinCount: 256,
    bodyLengthMm: 17.0, bodyWidthMm: 17.0,
    padLengthMm: 0.5, padWidthMm: 0.5,
    pitchMm: 1.0, padSpacingMm: 15.0,
    silkMarginMm: 0.2, courtyardMarginMm: 0.3
  }
];

export const ALL_TEMPLATES: PackageTemplate[] = [...PASSIVE_TEMPLATES, ...IC_TEMPLATES];

export function findTemplate(id: string): PackageTemplate | undefined {
  return ALL_TEMPLATES.find((t) => t.id === id);
}
```

**Step 2: Commit**

```bash
git add Frontend/src/features/boomflow/data/package-templates.ts
git commit -m "feat(library-creator): add IPC-7351 package template data"
```

---
### Task 4: Create Zustand Store for Library Creator

**Files:**
- Create: `Frontend/src/features/boomflow/stores/library-creator-store.ts`

**Step 1: Create the store file**

Create a dedicated Zustand store following the pattern in `store.ts` (lines 187-200 for `runAction`):

```typescript
import { create } from "zustand";
import { toast } from "sonner";
import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { resolveError } from "@/features/boomflow/utils";
import type {
  CreateFootprintPayload,
  CreateFootprintResult,
  CreateSymbolPayload,
  CreateSymbolResult,
  LibraryCreatorEntry,
  LibraryCreatorStep,
  PackageFamily,
  PackageTemplate,
  PinDefinition,
  PinArrangement,
  ResolvedError,
} from "@/features/boomflow/types";
import { findTemplate } from "@/features/boomflow/data/package-templates";

interface LibraryCreatorState {
  // Navigation
  currentEntry: LibraryCreatorEntry;
  currentStep: LibraryCreatorStep;

  // Package selection
  selectedFamily: PackageFamily;
  selectedTemplateId: string;
  selectedTemplate: PackageTemplate | null;

  // Dimensions (editable, initialized from template)
  pinCount: number;
  bodyLengthMm: number;
  bodyWidthMm: number;
  padLengthMm: number;
  padWidthMm: number;
  pitchMm: number;
  padSpacingMm: number;
  soldermaskExpansionMm: number;
  hasExposedPad: boolean;
  exposedPadLengthMm: number;
  exposedPadWidthMm: number;

  // Pin definitions
  pins: PinDefinition[];

  // Part info
  partName: string;
  outputDir: string;

  // Generation state
  busy: boolean;
  lastError: ResolvedError | null;
  generatedFootprintPath: string | null;
  generatedSymbolPath: string | null;

  // Actions
  setEntry: (entry: LibraryCreatorEntry) => void;
  setStep: (step: LibraryCreatorStep) => void;
  selectTemplate: (templateId: string) => void;
  setFamily: (family: PackageFamily) => void;
  setPinCount: (count: number) => void;
  setDimension: (key: string, value: number) => void;
  setPins: (pins: PinDefinition[]) => void;
  updatePin: (index: number, pin: Partial<PinDefinition>) => void;
  setPartName: (name: string) => void;
  setOutputDir: (dir: string) => void;
  generateFootprint: () => Promise<void>;
  generateSymbol: () => Promise<void>;
  reset: () => void;
}

const INITIAL_STATE = {
  currentEntry: "manual" as LibraryCreatorEntry,
  currentStep: "entry" as LibraryCreatorStep,
  selectedFamily: "passive" as PackageFamily,
  selectedTemplateId: "",
  selectedTemplate: null as PackageTemplate | null,
  pinCount: 2,
  bodyLengthMm: 0,
  bodyWidthMm: 0,
  padLengthMm: 0,
  padWidthMm: 0,
  pitchMm: 0,
  padSpacingMm: 0,
  soldermaskExpansionMm: 0.05,
  hasExposedPad: false,
  exposedPadLengthMm: 0,
  exposedPadWidthMm: 0,
  pins: [] as PinDefinition[],
  partName: "",
  outputDir: "",
  busy: false,
  lastError: null as ResolvedError | null,
  generatedFootprintPath: null as string | null,
  generatedSymbolPath: null as string | null,
};

export const useLibraryCreatorStore = create<LibraryCreatorState>((set, get) => ({
  ...INITIAL_STATE,

  setEntry: (entry) => set({ currentEntry: entry }),

  setStep: (step) => set({ currentStep: step }),

  selectTemplate: (templateId) => {
    const template = findTemplate(templateId);
    if (!template) return;
    set({
      selectedTemplateId: templateId,
      selectedTemplate: template,
      selectedFamily: template.family,
      pinCount: template.defaultPinCount,
      bodyLengthMm: template.bodyLengthMm,
      bodyWidthMm: template.bodyWidthMm,
      padLengthMm: template.padLengthMm,
      padWidthMm: template.padWidthMm,
      pitchMm: template.pitchMm,
      padSpacingMm: template.padSpacingMm,
      hasExposedPad: template.hasExposedPad ?? false,
      exposedPadLengthMm: template.exposedPadLengthMm ?? 0,
      exposedPadWidthMm: template.exposedPadWidthMm ?? 0,
    });
  },

  setFamily: (family) => set({ selectedFamily: family }),

  setPinCount: (count) => set({ pinCount: count }),

  setDimension: (key, value) => set({ [key]: value } as Partial<LibraryCreatorState>),

  setPins: (pins) => set({ pins }),

  updatePin: (index, updates) => {
    const pins = [...get().pins];
    if (index >= 0 && index < pins.length) {
      pins[index] = { ...pins[index], ...updates };
      set({ pins });
    }
  },

  setPartName: (name) => set({ partName: name }),
  setOutputDir: (dir) => set({ outputDir: dir }),

  generateFootprint: async () => {
    const state = get();
    set({ busy: true, lastError: null });
    try {
      const payload: CreateFootprintPayload = {
        packageType: state.selectedTemplateId,
        pinArrangement: state.selectedTemplate?.pinArrangement ?? "dual",
        partName: state.partName,
        outputDir: state.outputDir,
        bodyLengthMm: state.bodyLengthMm,
        bodyWidthMm: state.bodyWidthMm,
        padLengthMm: state.padLengthMm,
        padWidthMm: state.padWidthMm,
        pitchMm: state.pitchMm,
        padSpacingMm: state.padSpacingMm,
        pinCount: state.pinCount,
        soldermaskExpansionMm: state.soldermaskExpansionMm,
        hasExposedPad: state.hasExposedPad,
        exposedPadLengthMm: state.exposedPadLengthMm,
        exposedPadWidthMm: state.exposedPadWidthMm,
        pins: state.pins.map((p) => ({ pinNumber: p.pinNumber, pinName: p.pinName })),
      };
      const result = await boomflowApi.createFootprint(payload);
      if (result.ok) {
        set({ generatedFootprintPath: result.filePath ?? null });
        toast.success(`Footprint created: ${result.filePath}`);
      } else {
        toast.error("Footprint generation failed.");
      }
    } catch (err) {
      const resolved = resolveError(err);
      set({ lastError: resolved });
      toast.error(resolved.message);
    } finally {
      set({ busy: false });
    }
  },

  generateSymbol: async () => {
    const state = get();
    set({ busy: true, lastError: null });
    try {
      const payload: CreateSymbolPayload = {
        partName: state.partName,
        outputPath: state.outputDir,
        packageType: state.selectedTemplateId,
        pinCount: state.pinCount,
        pins: state.pins,
      };
      const result = await boomflowApi.createSymbol(payload);
      if (result.ok) {
        set({ generatedSymbolPath: result.filePath ?? null });
        toast.success(`Symbol created: ${result.filePath}`);
      } else {
        toast.error("Symbol generation failed.");
      }
    } catch (err) {
      const resolved = resolveError(err);
      set({ lastError: resolved });
      toast.error(resolved.message);
    } finally {
      set({ busy: false });
    }
  },

  reset: () => set(INITIAL_STATE),
}));
```

**Step 2: Commit**

```bash
git add Frontend/src/features/boomflow/stores/library-creator-store.ts
git commit -m "feat(library-creator): add dedicated Zustand store"
```

---

### Task 5: Create Pin Inference Logic

**Files:**
- Create: `Frontend/src/features/boomflow/data/pin-inference.ts`

**Step 1: Create inference module**

```typescript
import type { PackageTemplate, PinDefinition, PinSide } from "@/features/boomflow/types";

/**
 * Generate default pin definitions based on package template and pin count.
 * For passive: 2 pins, both PASSIVE.
 * For dual IC: left side pins 1..N/2, right side pins N..N/2+1 (standard DIP numbering).
 * For quad IC: pins distributed counter-clockwise starting from bottom-left.
 * For grid (BGA): row letters A-Z, columns 1-N.
 */
export function inferPins(template: PackageTemplate, pinCount: number): PinDefinition[] {
  if (template.family === "passive") {
    return inferPassivePins(pinCount);
  }
  switch (template.pinArrangement) {
    case "dual":
      return inferDualPins(pinCount);
    case "quad":
      return inferQuadPins(pinCount);
    case "grid":
      return inferGridPins(pinCount);
    default:
      return inferDualPins(pinCount);
  }
}

function inferPassivePins(pinCount: number): PinDefinition[] {
  if (pinCount === 2) {
    return [
      { pinNumber: "1", pinName: "1", pinFunction: "PASSIVE", side: "left" },
      { pinNumber: "2", pinName: "2", pinFunction: "PASSIVE", side: "right" },
    ];
  }
  return Array.from({ length: pinCount }, (_, i) => ({
    pinNumber: String(i + 1),
    pinName: String(i + 1),
    pinFunction: "PASSIVE" as const,
    side: (i < pinCount / 2 ? "left" : "right") as PinSide,
  }));
}

function inferDualPins(pinCount: number): PinDefinition[] {
  const half = Math.ceil(pinCount / 2);
  const pins: PinDefinition[] = [];
  // Left side: pin 1 to half (top to bottom)
  for (let i = 0; i < half; i++) {
    pins.push({
      pinNumber: String(i + 1),
      pinName: `P${i + 1}`,
      pinFunction: "IO",
      side: "left",
    });
  }
  // Right side: pin N down to half+1 (top to bottom)
  for (let i = 0; i < pinCount - half; i++) {
    pins.push({
      pinNumber: String(pinCount - i),
      pinName: `P${pinCount - i}`,
      pinFunction: "IO",
      side: "right",
    });
  }
  return pins;
}

function inferQuadPins(pinCount: number): PinDefinition[] {
  const perSide = Math.floor(pinCount / 4);
  const pins: PinDefinition[] = [];
  const sides: PinSide[] = ["bottom", "right", "top", "left"];
  let pinNum = 1;
  for (const side of sides) {
    const count = side === "left" ? pinCount - 3 * perSide : perSide;
    for (let i = 0; i < count; i++) {
      pins.push({
        pinNumber: String(pinNum),
        pinName: `P${pinNum}`,
        pinFunction: "IO",
        side,
      });
      pinNum++;
    }
  }
  return pins;
}

function inferGridPins(pinCount: number): PinDefinition[] {
  const gridSize = Math.ceil(Math.sqrt(pinCount));
  const pins: PinDefinition[] = [];
  let count = 0;
  for (let row = 0; row < gridSize && count < pinCount; row++) {
    const rowLetter = String.fromCharCode(65 + row); // A, B, C, ...
    for (let col = 1; col <= gridSize && count < pinCount; col++) {
      pins.push({
        pinNumber: `${rowLetter}${col}`,
        pinName: `${rowLetter}${col}`,
        pinFunction: "IO",
        side: "left", // BGA pins don't have a meaningful side for schematic
      });
      count++;
    }
  }
  return pins;
}

/**
 * Parse a CSV string into pin definitions.
 * Expected columns: pinNumber, pinName, pinFunction (optional), side (optional)
 */
export function parsePinCsv(csvText: string): PinDefinition[] {
  const lines = csvText.trim().split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];

  const header = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const numIdx = header.indexOf("pinnumber") >= 0 ? header.indexOf("pinnumber") : header.indexOf("pin");
  const nameIdx = header.indexOf("pinname") >= 0 ? header.indexOf("pinname") : header.indexOf("name");
  const funcIdx = header.indexOf("pinfunction") >= 0 ? header.indexOf("pinfunction") : header.indexOf("function");
  const sideIdx = header.indexOf("side");

  if (numIdx < 0) return [];

  return lines.slice(1).map((line) => {
    const cols = line.split(",").map((c) => c.trim());
    return {
      pinNumber: cols[numIdx] || "",
      pinName: cols[nameIdx >= 0 ? nameIdx : numIdx] || cols[numIdx] || "",
      pinFunction: (cols[funcIdx] as PinDefinition["pinFunction"]) || "IO",
      side: (cols[sideIdx] as PinSide) || "left",
    };
  }).filter((p) => p.pinNumber);
}
```

**Step 2: Commit**

```bash
git add Frontend/src/features/boomflow/data/pin-inference.ts
git commit -m "feat(library-creator): add pin inference and CSV parsing"
```
### Task 6: Create Frontend Wizard Views

**Files:**
- Create: `Frontend/src/features/boomflow/views/library-creator/library-creator-view.tsx`
- Create: `Frontend/src/features/boomflow/views/library-creator/step-package-select.tsx`
- Create: `Frontend/src/features/boomflow/views/library-creator/step-dimensions.tsx`
- Create: `Frontend/src/features/boomflow/views/library-creator/step-pin-definition.tsx`
- Create: `Frontend/src/features/boomflow/views/library-creator/step-preview-generate.tsx`
- Create: `Frontend/src/features/boomflow/views/library-creator/footprint-preview-svg.tsx`
- Create: `Frontend/src/features/boomflow/views/library-creator/symbol-preview-svg.tsx`
- Modify: `Frontend/src/features/boomflow/views/app-content.tsx:29,101-103`

This is a large task. The key files and their responsibilities:

**library-creator-view.tsx** - Main wrapper with step navigation:
- Renders the entry selection page (3 cards: Search, AI, Manual)
- For manual entry: shows wizard steps with Back/Next buttons
- Step indicator at top showing current progress
- Uses `useLibraryCreatorStore` for state

**step-package-select.tsx** - Step 1 of manual wizard:
- RadioGroup toggle between "passive" and "ic" families
- Grid of clickable Card components for each package template
- Selecting a card calls `selectTemplate(templateId)`
- Uses templates from `package-templates.ts`

**step-dimensions.tsx** - Step 2 of manual wizard:
- Form with Input fields for all dimensions
- Pre-filled from selected template, all editable
- Pin count input for IC packages
- Small SVG diagram showing which dimension is which

**step-pin-definition.tsx** - Step 3 of manual wizard:
- Three tab options: Manual, Smart Infer, CSV Import
- Manual: scrollable table with per-pin rows (pinNumber, pinName, pinFunction dropdown, side dropdown)
- Smart Infer: button that calls `inferPins()` and populates the table
- CSV Import: textarea or file upload, parsed with `parsePinCsv()`

**step-preview-generate.tsx** - Step 4 (shared by all entries):
- Side-by-side SVG panels: footprint preview (left) and symbol preview (right)
- Part name input field
- Output directory picker (using `pickDirectory`)
- Bridge status indicators for Allegro and Capture
- Generate button that calls `generateFootprint()` and `generateSymbol()`
- Success: shows file paths, optional "Upload to Library" button

**footprint-preview-svg.tsx** - Pure SVG component:
- Renders pads as rectangles/circles at calculated positions
- Draws silkscreen outline
- Shows courtyard boundary
- Pin 1 indicator mark
- Scales to fit container

**symbol-preview-svg.tsx** - Pure SVG component:
- Renders rectangular body
- Pin stubs on sides with names and numbers
- Pin function indicators (triangle for input, etc.)
- Scales to fit container

**Step 1: Create all view files** (see code above for structure)

**Step 2: Wire into app-content.tsx**

Add import at line 29:
```typescript
import { LibraryCreatorView } from "@/features/boomflow/views/library-creator/library-creator-view";
```

Add routing case in `renderToolBody()` before the generic fallback (line 101):
```typescript
if (currentView === "tool" && selectedToolId === "library-creator") {
  return <LibraryCreatorView />;
}
```

**Step 3: Commit**

```bash
git add Frontend/src/features/boomflow/views/library-creator/
git add Frontend/src/features/boomflow/views/app-content.tsx
git commit -m "feat(library-creator): add wizard UI with preview SVGs"
```

---

### Task 7: Add Allegro SKILL Footprint Generation

**Files:**
- Create: `Cadence/allegro/tools/create_library.il`
- Modify: `Cadence/allegro/boomflow_bridge.il:64-87` (add function mapping)

**Step 1: Create SKILL file**

Create `Cadence/allegro/tools/create_library.il` with the main procedure `boomflow_CreateFootprint`. This should:

1. Parse parameters (packageType, pinArrangement, bodyLength, bodyWidth, padLength, padWidth, pitch, padSpacing, pinCount, soldermaskExpansion, partName, outputDir, hasExposedPad, exposedPadLength, exposedPadWidth, pinsJson)
2. Create padstack using `axlDBCreatePadStack` (reuse pattern from `create_pad.il:538-548`)
3. Calculate pad positions based on pinArrangement:
   - "dual": two columns separated by padSpacing, rows spaced by pitch
   - "quad": four sides of rectangle
   - "grid": NxN matrix spaced by pitch
4. Open new symbol editor, place pads at positions
5. Draw silkscreen outline
6. Draw assembly outline
7. Place REF DES text
8. Save as .psm and .dra
9. Return file path

**Step 2: Register in boomflow_bridge.il**

Add to `boomflow_tool_file_path` function (line 64-87):
```skill
(member(funcName '("boomflow_CreateFootprint"))
  strcat(toolsDir "create_library.il"))
```

**Step 3: Commit**

```bash
git add Cadence/allegro/tools/create_library.il Cadence/allegro/boomflow_bridge.il
git commit -m "feat(library-creator): add SKILL footprint generation"
```

---

### Task 8: Add IPC Handlers in Electron Main Process

**Files:**
- Modify: `Frontend/electron/main.cjs` (add new ipcMain.handle)

**Step 1: Add allegro:create-footprint handler**

Follow the exact pattern of `allegro:create-pad` (main.cjs lines 1733-1850):

```javascript
ipcMain.handle("allegro:create-footprint", invokeResult(async (_event, payload = {}) => {
  const {
    packageType, pinArrangement, partName, outputDir,
    bodyLengthMm, bodyWidthMm, padLengthMm, padWidthMm,
    pitchMm, padSpacingMm, pinCount, soldermaskExpansionMm,
    hasExposedPad, exposedPadLengthMm, exposedPadWidthMm, pins
  } = payload;

  // Validate required fields
  if (!partName) throw appError("INVALID_PARAM", "Part name is required.");
  if (!outputDir) throw appError("INVALID_PARAM", "Output directory is required.");
  if (!packageType) throw appError("INVALID_PARAM", "Package type is required.");

  const outputDirSkill = outputDir.replace(/\\/g, "/");
  const pinsJson = JSON.stringify(pins || []);

  const execResult = await executeSkillRequest({
    target: "command",
    command: "boomflow_CreateFootprint",
    params: [
      packageType, pinArrangement || "dual", partName, outputDirSkill,
      bodyLengthMm || 0, bodyWidthMm || 0, padLengthMm || 0, padWidthMm || 0,
      pitchMm || 0, padSpacingMm || 0, pinCount || 2, soldermaskExpansionMm || 0.05,
      hasExposedPad ? 1 : 0, exposedPadLengthMm || 0, exposedPadWidthMm || 0,
      pinsJson
    ],
    executionMode: "bridge",
    toolFile: "create_library",
    bridgeTimeoutMs: 120000
  });

  const resultText = normalizeSkillResultText(execResult?.result);
  const filePath = normalizeSkillResultPath(resultText);

  return { ...execResult, filePath };
}));
```

**Step 2: Add capture:create-symbol handler** (placeholder for Phase 1)

```javascript
ipcMain.handle("capture:create-symbol", invokeResult(async (_event, payload = {}) => {
  // TODO: Implement via capture bridge in Phase 4
  throw appError("NOT_IMPLEMENTED", "Capture symbol creation is coming soon.");
}));
```

**Step 3: Commit**

```bash
git add Frontend/electron/main.cjs
git commit -m "feat(library-creator): add IPC handlers for footprint/symbol generation"
```

---

## Phase 2: Online Search (Nexar API)

### Task 9: Create Nexar GraphQL Client

**Files:**
- Create: `Frontend/electron/nexar-client.cjs`

Implement a Node.js module that:
1. Authenticates with Nexar using OAuth2 client credentials
2. Searches components by part number via GraphQL
3. Downloads CAD model files (Cadence format)
4. Extracts ZIP to local directory
5. Returns file paths of .olb, .dra, .pad, .psm files

### Task 10: Add Search Flow Frontend

**Files:**
- Create: `Frontend/src/features/boomflow/views/library-creator/search-flow.tsx`
- Modify: `Frontend/electron/main.cjs` (add `library-creator:search-online` handler)
- Modify: `Frontend/electron/preload.cjs`
- Modify: `Frontend/src/features/boomflow/api/boomflow-api.ts`

### Task 11: Add Settings for Nexar Credentials

**Files:**
- Modify: `Frontend/src/features/boomflow/types.ts` (extend AppFormState)
- Modify: `Frontend/src/features/boomflow/views/settings-view.tsx`

---

## Phase 3: AI Recognition

### Task 12: Create AI Recognizer Module

**Files:**
- Create: `Frontend/electron/ai-recognizer.cjs`

Implement a Node.js module that:
1. Accepts image/PDF buffer
2. Calls Claude API or OpenAI API (user configurable) with vision prompt
3. Parses structured JSON response (pin table + package dimensions)
4. Returns typed result matching PinDefinition[] + dimension fields

### Task 13: Add AI Recognition Frontend

**Files:**
- Create: `Frontend/src/features/boomflow/views/library-creator/ai-recognize-flow.tsx`
- Modify: `Frontend/electron/main.cjs` (add `library-creator:ai-recognize` handler)

### Task 14: Add Settings for AI Provider

**Files:**
- Modify: `Frontend/src/features/boomflow/types.ts` (extend AppFormState)
- Modify: `Frontend/src/features/boomflow/views/settings-view.tsx`

---

## Phase 4: Polish and Integration

### Task 15: Capture Symbol Generation via TCL Bridge

**Files:**
- Modify: `Cadence/capture/capture_bridge.tcl` (add createSymbol command)
- Modify: `Frontend/electron/main.cjs` (implement capture:create-symbol)

### Task 16: ComponentLibrary Upload Integration

**Files:**
- Modify: `Frontend/src/features/boomflow/views/library-creator/step-preview-generate.tsx`
- Reuse: `Frontend/src/features/boomflow/api/component-library-api.ts`

---

## Verification

After each phase, verify:

1. **Phase 1**: Open BoomFlow > see "Library Creator" in tool list > click > see 3 entry cards > Manual > select 0402 > dimensions auto-fill > pin table shows 2 passive pins > SVG preview renders > Generate footprint via Allegro bridge
2. **Phase 2**: Search entry > type "STM32F103C8T6" > results from Nexar > download > files saved locally
3. **Phase 3**: AI entry > upload pin diagram screenshot > AI returns pin table draft > edit > generate
4. **Phase 4**: Capture symbol generated via TCL bridge > optional upload to ComponentLibrary
