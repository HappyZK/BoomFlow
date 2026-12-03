import { create } from "zustand";

import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import {
  LAYER_CLASS_OPTIONS,
  LAYER_SUBCLASS_OPTIONS
} from "@/features/boomflow/constants";
import type {
  SilkAllegroLayer,
  SilkFontDto,
  SilkImageOptions,
  SilkLogoDto,
  SilkOutputOptions,
  SilkParsedPreview,
  SilkPreviewMeta,
  SilkState
} from "@/features/boomflow/types";

export const DEFAULT_SILK_STATE: SilkState = {
  mode: "text",
  unit: "mm",
  text: "BoomFlow",
  font: "Microsoft YaHei",
  fontPoints: 12,
  sizeMm: 3,
  customWidthMm: "",
  customHeightMm: "",
  spacingMm: 0,
  lineSpacingMm: "",
  align: "left",
  bold: false,
  italic: false,
  underline: false,
  imageWidthMm: 20,
  imageHeightMm: 20,
  keepRatio: true,
  structureMode: "auto",
  detailStrength: 60,
  autoThreshold: true,
  threshold: 128,
  invert: false,
  denoise: true,
  crop: true,
  subpixel: true,
  epsPx: 0,
  svgErrorMm: 0.0001,
  svgWhiteCutout: true,
  outputKind: "shape",
  strokeWidthMm: 0.08,
  hatchGapMm: 0,
  mirrorH: false,
  mirrorV: false,
  angle: 0,
  layerClass: "BOARD GEOMETRY",
  layerSubclass: "SILKSCREEN_TOP",
  autoMirrorBottom: true,
  placeMode: "pick",
  xMm: 0,
  yMm: 0,
  show1206Ref: false
};

export const FONT_SIZE_PRESETS: Array<{ labelZh: string; labelEn: string; pt: number }> = [
  { labelZh: "初号 (42pt)", labelEn: "42 pt", pt: 42 },
  { labelZh: "小初 (36pt)", labelEn: "36 pt", pt: 36 },
  { labelZh: "一号 (26pt)", labelEn: "26 pt", pt: 26 },
  { labelZh: "二号 (22pt)", labelEn: "22 pt", pt: 22 },
  { labelZh: "三号 (16pt)", labelEn: "16 pt", pt: 16 },
  { labelZh: "小三 (15pt)", labelEn: "15 pt", pt: 15 },
  { labelZh: "四号 (14pt)", labelEn: "14 pt", pt: 14 },
  { labelZh: "小四 (12pt)", labelEn: "12 pt", pt: 12 },
  { labelZh: "五号 (10.5pt)", labelEn: "10.5 pt", pt: 10.5 },
  { labelZh: "小五 (9pt)", labelEn: "9 pt", pt: 9 },
  { labelZh: "六号 (7.5pt)", labelEn: "7.5 pt", pt: 7.5 },
  { labelZh: "七号 (5.5pt)", labelEn: "5.5 pt", pt: 5.5 }
];

const DEFAULT_FALLBACK_LAYERS: SilkAllegroLayer[] = [
  { layerClass: "BOARD GEOMETRY", layerSubclass: "SILKSCREEN_TOP" },
  { layerClass: "BOARD GEOMETRY", layerSubclass: "SILKSCREEN_BOTTOM" },
  { layerClass: "BOARD GEOMETRY", layerSubclass: "ASSEMBLY_TOP" },
  { layerClass: "BOARD GEOMETRY", layerSubclass: "ASSEMBLY_BOTTOM" },
  { layerClass: "BOARD GEOMETRY", layerSubclass: "SOLDERMASK_TOP" },
  { layerClass: "BOARD GEOMETRY", layerSubclass: "SOLDERMASK_BOTTOM" },
  { layerClass: "BOARD GEOMETRY", layerSubclass: "DIMENSION" },
  { layerClass: "PACKAGE GEOMETRY", layerSubclass: "SILKSCREEN_TOP" },
  { layerClass: "PACKAGE GEOMETRY", layerSubclass: "SILKSCREEN_BOTTOM" },
  { layerClass: "PACKAGE GEOMETRY", layerSubclass: "ASSEMBLY_TOP" },
  { layerClass: "PACKAGE GEOMETRY", layerSubclass: "ASSEMBLY_BOTTOM" },
  { layerClass: "ETCH", layerSubclass: "TOP" },
  { layerClass: "ETCH", layerSubclass: "BOTTOM" }
];

export function isBottomLayerSubclass(subclass: string): boolean {
  const upper = subclass.trim().toUpperCase();
  return upper === "BOTTOM" || upper.endsWith("_BOTTOM");
}

export function parseSilkPreviewBuffer(
  raw: ArrayBuffer | ArrayBufferView | number[]
): SilkParsedPreview {
  let buf: ArrayBuffer;
  let byteOffset = 0;
  let byteLength = 0;

  if (raw instanceof ArrayBuffer) {
    buf = raw;
    byteLength = raw.byteLength;
  } else if (ArrayBuffer.isView(raw)) {
    buf = raw.buffer as ArrayBuffer;
    byteOffset = raw.byteOffset;
    byteLength = raw.byteLength;
  } else if (Array.isArray(raw)) {
    const bytes = Uint8Array.from(raw);
    buf = bytes.buffer;
    byteLength = bytes.byteLength;
  } else {
    throw new Error("Invalid binary preview payload from desktop backend.");
  }

  if (byteLength < 4) {
    throw new Error("Truncated binary preview payload.");
  }

  const dv = new DataView(buf, byteOffset, byteLength);
  const jsonLen = dv.getUint32(0, true);
  if (4 + jsonLen > byteLength) {
    throw new Error("Corrupted binary preview header length.");
  }
  const metaText = new TextDecoder().decode(new Uint8Array(buf, byteOffset + 4, jsonLen));
  const meta = JSON.parse(metaText) as SilkPreviewMeta;
  const coordsOffset = byteOffset + 4 + jsonLen;
  const coordsCount = Math.floor((byteLength - 4 - jsonLen) / 4);
  const coords =
    coordsOffset % 4 === 0
      ? new Float32Array(buf, coordsOffset, coordsCount)
      : new Float32Array(buf.slice(coordsOffset, coordsOffset + coordsCount * 4));
  return { meta, coords };
}

export function buildSilkOutputOptions(silk: SilkState): SilkOutputOptions {
  const kind =
    silk.mode !== "text" && silk.outputKind === "knockout" ? "shape" : silk.outputKind;
  return {
    kind,
    strokeWidthMm: Number.isFinite(silk.strokeWidthMm) && silk.strokeWidthMm > 0 ? silk.strokeWidthMm : 0.08,
    hatchGapMm: Number.isFinite(silk.hatchGapMm) && silk.hatchGapMm >= 0 ? silk.hatchGapMm : 0,
    layerSubclass: silk.layerSubclass,
    autoMirrorBottom: silk.autoMirrorBottom
  };
}

export function buildSilkImageOptions(silk: SilkState): SilkImageOptions {
  return {
    widthMm: Math.max(0.2, silk.imageWidthMm || 20),
    heightMm: Math.max(0.2, silk.imageHeightMm || 20),
    keepRatio: silk.keepRatio,
    structureMode: silk.structureMode,
    detailStrength: silk.detailStrength,
    autoThreshold: silk.autoThreshold,
    threshold: silk.threshold,
    invert: silk.invert,
    denoise: silk.denoise,
    crop: silk.crop,
    subpixel: silk.subpixel,
    epsPx: Math.max(0, silk.epsPx || 0),
    svgErrorMm: Math.max(0.00001, silk.svgErrorMm || 0.0001),
    svgWhiteCutout: silk.svgWhiteCutout,
    mirrorH: silk.mirrorH,
    mirrorV: silk.mirrorV,
    angle: Number.isFinite(silk.angle) ? silk.angle : 0
  };
}

interface SilkToolStoreState {
  silk: SilkState;
  setSilk: (updater: SilkState | ((prev: SilkState) => SilkState)) => void;
  fonts: SilkFontDto[];
  fontsLoaded: boolean;
  logos: SilkLogoDto[];
  logosLoaded: boolean;
  allegroLayers: SilkAllegroLayer[];
  layersLive: boolean;
  layerClassOptions: string[];
  layerSubclassOptions: string[];
  preview: SilkParsedPreview | null;
  previewLoading: boolean;
  previewError: string;
  selectedLogoId: string | null;
  loadedImageName: string;
  loadedImageThumb: string;
  loadedIsVector: boolean;
  loadedIsBuiltin: boolean;
  imageAspect: number;
  placing: boolean;
  canUndo: boolean;
  setPreview: (preview: SilkParsedPreview | null) => void;
  setPreviewLoading: (loading: boolean) => void;
  setPreviewError: (error: string) => void;
  setPlacing: (placing: boolean) => void;
  setCanUndo: (canUndo: boolean) => void;
  setLoadedMeta: (patch: {
    selectedLogoId?: string | null;
    loadedImageName?: string;
    loadedImageThumb?: string;
    loadedIsVector?: boolean;
    loadedIsBuiltin?: boolean;
    imageAspect?: number;
  }) => void;
  loadFonts: () => Promise<void>;
  loadLogos: () => Promise<void>;
  loadAllegroLayers: () => Promise<boolean>;
}

export const useSilkToolStore = create<SilkToolStoreState>((set, get) => ({
  silk: DEFAULT_SILK_STATE,
  fonts: [],
  fontsLoaded: false,
  logos: [],
  logosLoaded: false,
  allegroLayers: DEFAULT_FALLBACK_LAYERS,
  layersLive: false,
  layerClassOptions: LAYER_CLASS_OPTIONS,
  layerSubclassOptions: LAYER_SUBCLASS_OPTIONS,
  preview: null,
  previewLoading: false,
  previewError: "",
  selectedLogoId: null,
  loadedImageName: "",
  loadedImageThumb: "",
  loadedIsVector: false,
  loadedIsBuiltin: false,
  imageAspect: 1,
  placing: false,
  canUndo: false,

  setSilk: (updater) =>
    set((state) => ({
      silk: typeof updater === "function" ? updater(state.silk) : updater
    })),

  setPreview: (preview) => set({ preview }),
  setPreviewLoading: (previewLoading) => set({ previewLoading }),
  setPreviewError: (previewError) => set({ previewError }),
  setPlacing: (placing) => set({ placing }),
  setCanUndo: (canUndo) => set({ canUndo }),
  setLoadedMeta: (patch) => set((state) => ({ ...state, ...patch })),

  loadFonts: async () => {
    if (get().fontsLoaded) return;
    try {
      const fonts = await boomflowApi.silkGetFonts();
      if (fonts.length > 0) {
        const currentFont = get().silk.font;
        const matched = fonts.find(
          (f) => f.family === currentFont || f.english === currentFont
        );
        set((state) => ({
          fonts,
          fontsLoaded: true,
          silk: matched
            ? { ...state.silk, font: matched.family }
            : { ...state.silk, font: fonts[0].family }
        }));
        return;
      }
    } catch {
      // Fallback gracefully when running in browser preview without Tauri
    }
    set({ fontsLoaded: true });
  },

  loadLogos: async () => {
    if (get().logosLoaded) return;
    try {
      const logos = await boomflowApi.silkGetLogos();
      set({ logos, logosLoaded: true });
    } catch {
      set({ logosLoaded: true });
    }
  },

  loadAllegroLayers: async () => {
    try {
      const live = await boomflowApi.silkGetAllegroLayers();
      if (live.length > 0) {
        const current = get().silk;
        const hasCurrent = live.some(
          (l) =>
            l.layerClass === current.layerClass &&
            l.layerSubclass === current.layerSubclass
        );
        const preferred =
          live.find(
            (l) =>
              l.layerClass === "BOARD GEOMETRY" &&
              l.layerSubclass === "SILKSCREEN_TOP"
          ) || live[0];
        set((state) => ({
          allegroLayers: live,
          layersLive: true,
          silk: hasCurrent
            ? state.silk
            : {
                ...state.silk,
                layerClass: preferred.layerClass,
                layerSubclass: preferred.layerSubclass
              }
        }));
        return true;
      }
    } catch {
      // Allegro offline or no board open; keep fallback layer presets
    }
    return false;
  }
}));
