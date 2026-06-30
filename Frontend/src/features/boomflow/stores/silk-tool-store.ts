import { create } from "zustand";

import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import {
  DEFAULT_FONT_FAMILY_OPTIONS,
  LAYER_CLASS_OPTIONS,
  LAYER_SUBCLASS_OPTIONS
} from "@/features/boomflow/constants";
import { useAppStore } from "@/features/boomflow/store";
import type { SilkState } from "@/features/boomflow/types";
import { mergeFontFamilyOptions } from "@/features/boomflow/utils";

const DEFAULT_SILK_STATE: SilkState = {
  mode: "text",
  text: "BoomFlow",
  bmpPath: "",
  font: "Arial",
  style: "Regular",
  layerClass: "BOARD GEOMETRY",
  layerSubclass: "DIMENSION",
  picSizeMm: 3,
  placeMode: "pick",
  xMm: 0,
  yMm: 0,
  mirror: false,
  neg: false
};

interface SilkToolState {
  silk: SilkState;
  setSilk: (updater: SilkState | ((prev: SilkState) => SilkState)) => void;
  fontFamilyOptions: string[];
  fontFamilyOptionsLoaded: boolean;
  layerClassOptions: string[];
  layerSubclassOptions: string[];
  loadSystemFontFamilies: () => Promise<void>;
  pickBmp: () => Promise<string | null>;
}

export const useSilkToolStore = create<SilkToolState>((set, get) => ({
  silk: DEFAULT_SILK_STATE,
  fontFamilyOptions: DEFAULT_FONT_FAMILY_OPTIONS,
  fontFamilyOptionsLoaded: false,
  layerClassOptions: LAYER_CLASS_OPTIONS,
  layerSubclassOptions: LAYER_SUBCLASS_OPTIONS,

  setSilk: (updater) =>
    set((state) => ({
      silk: typeof updater === "function" ? updater(state.silk) : updater
    })),

  loadSystemFontFamilies: async () => {
    if (get().fontFamilyOptionsLoaded) {
      return;
    }
    try {
      const result = await boomflowApi.getSystemFontFamilies();
      set({
        fontFamilyOptions: mergeFontFamilyOptions(result.fonts),
        fontFamilyOptionsLoaded: true
      });
    } catch {
      useAppStore
        .getState()
        .appendLog("[warn] Cannot read system fonts. Fallback to default font list.");
      set({
        fontFamilyOptions: mergeFontFamilyOptions(),
        fontFamilyOptionsLoaded: true
      });
    }
  },

  pickBmp: async () => {
    const selected = await boomflowApi.pickBmp();
    if (selected) {
      set((state) => ({
        silk: {
          ...state.silk,
          bmpPath: selected
        }
      }));
    }
    return selected;
  }
}));
