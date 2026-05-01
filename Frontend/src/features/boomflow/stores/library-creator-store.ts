import { create } from "zustand";
import { toast } from "sonner";
import i18n from "@/i18n";
import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { resolveError } from "@/features/boomflow/utils";
import type {
  CreateFootprintPayload,
  CreateSymbolPayload,
  LibraryCreatorEntry,
  LibraryCreatorStep,
  PackageFamily,
  PackageTemplate,
  PinDefinition,
  ResolvedError,
} from "@/features/boomflow/types";
import { findTemplate } from "@/features/boomflow/data/package-templates";

interface LibraryCreatorState {
  currentEntry: LibraryCreatorEntry;
  currentStep: LibraryCreatorStep;
  selectedFamily: PackageFamily;
  selectedTemplateId: string;
  selectedTemplate: PackageTemplate | null;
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
  pins: PinDefinition[];
  partName: string;
  outputDir: string;
  busy: boolean;
  lastError: ResolvedError | null;
  generatedFootprintPath: string | null;
  generatedScriptPath: string | null;
  generatedSymbolPath: string | null;

  setEntry: (entry: LibraryCreatorEntry) => void;
  setStep: (step: LibraryCreatorStep) => void;
  selectTemplate: (
    templateId: string,
    options?: { preserveCurrentValues?: boolean }
  ) => void;
  setFamily: (family: PackageFamily) => void;
  setPinCount: (count: number) => void;
  setDimension: (key: string, value: number | boolean) => void;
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
  generatedScriptPath: null as string | null,
  generatedSymbolPath: null as string | null,
};

export const useLibraryCreatorStore = create<LibraryCreatorState>((set, get) => ({
  ...INITIAL_STATE,

  setEntry: (entry) => set({ currentEntry: entry }),
  setStep: (step) => set({ currentStep: step }),

  selectTemplate: (templateId, options) => {
    const template = findTemplate(templateId);
    if (!template) return;
    const preserveCurrentValues = Boolean(options?.preserveCurrentValues);
    set({
      selectedTemplateId: templateId,
      selectedTemplate: template,
      selectedFamily: template.family,
      pinCount: preserveCurrentValues ? get().pinCount : template.defaultPinCount,
      bodyLengthMm: preserveCurrentValues ? get().bodyLengthMm : template.bodyLengthMm,
      bodyWidthMm: preserveCurrentValues ? get().bodyWidthMm : template.bodyWidthMm,
      padLengthMm: preserveCurrentValues ? get().padLengthMm : template.padLengthMm,
      padWidthMm: preserveCurrentValues ? get().padWidthMm : template.padWidthMm,
      pitchMm: preserveCurrentValues ? get().pitchMm : template.pitchMm,
      padSpacingMm: preserveCurrentValues ? get().padSpacingMm : template.padSpacingMm,
      hasExposedPad: preserveCurrentValues ? get().hasExposedPad : (template.hasExposedPad ?? false),
      exposedPadLengthMm: preserveCurrentValues ? get().exposedPadLengthMm : (template.exposedPadLengthMm ?? 0),
      exposedPadWidthMm: preserveCurrentValues ? get().exposedPadWidthMm : (template.exposedPadWidthMm ?? 0),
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
      if (!state.selectedTemplateId || !state.selectedTemplate) {
        throw new Error("Select a package template before generating a footprint.");
      }

      const payload: CreateFootprintPayload = {
        packageType: state.selectedTemplateId,
        pinArrangement: state.selectedTemplate.pinArrangement,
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
        set({
          generatedFootprintPath: result.filePath ?? null,
          generatedScriptPath: null,
        });
        toast.success(i18n.t("library-creator:footprintCreated", { path: result.filePath }));
      } else {
        toast.error(i18n.t("library-creator:footprintGenFailed"));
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
        const msg = (result as { message?: string }).message;
        toast.success(msg || i18n.t("library-creator:symbolCreated", { path: result.filePath }));
      } else {
        toast.error(i18n.t("library-creator:symbolGenFailed"));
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
