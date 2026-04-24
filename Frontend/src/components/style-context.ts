import { createContext, useContext } from "react"

import {
  PRESETS,
  type FontName,
  type IconLibraryName,
  type PresetName,
  type StyleName,
  type StylePreset,
} from "@/components/style-options"

export interface StyleContextValue {
  style: StyleName
  setStyle: (style: StyleName) => void
  font: FontName
  setFont: (font: FontName) => void
  iconLibrary: IconLibraryName
  setIconLibrary: (iconLibrary: IconLibraryName) => void
  presets: readonly StylePreset[]
  preset: PresetName | "custom"
  applyPreset: (presetName: PresetName) => void
}

export const StyleContext = createContext<StyleContextValue>({
  style: "nova",
  setStyle: () => {},
  font: "inter",
  setFont: () => {},
  iconLibrary: "hugeicons",
  setIconLibrary: () => {},
  presets: PRESETS,
  preset: "custom",
  applyPreset: () => {},
})

export function useStyle() {
  return useContext(StyleContext)
}
