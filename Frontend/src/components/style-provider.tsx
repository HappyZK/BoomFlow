import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from "react"
import { iconLibraries, type IconLibraryName as ShadcnIconLibraryName } from "shadcn/icons"

export const STYLE_NAMES = ["nova", "vega", "lyra", "maia", "mira"] as const
export type StyleName = (typeof STYLE_NAMES)[number]

export const FONT_OPTIONS = [
  {
    value: "geist",
    label: "Geist",
    family:
      '"Geist Variable", "Inter Variable", Inter, "Segoe UI", "Microsoft YaHei UI", sans-serif',
  },
  {
    value: "inter",
    label: "Inter",
    family:
      '"Inter Variable", Inter, "Segoe UI", "Microsoft YaHei UI", "PingFang SC", sans-serif',
  },
  {
    value: "figtree",
    label: "Figtree",
    family:
      '"Figtree Variable", "Inter Variable", Inter, "Segoe UI", "Microsoft YaHei UI", sans-serif',
  },
  {
    value: "jetbrains-mono",
    label: "JetBrains Mono",
    family:
      '"JetBrains Mono Variable", "Consolas", "SFMono-Regular", "Microsoft YaHei Mono", monospace',
  },
] as const

export type FontName = (typeof FONT_OPTIONS)[number]["value"]

export type IconLibraryName = Extract<
  ShadcnIconLibraryName,
  "lucide" | "tabler" | "phosphor" | "remixicon" | "hugeicons"
>

export const ICON_LIBRARY_OPTIONS: Array<{
  value: IconLibraryName
  label: string
  description: string
}> = [
  {
    value: "lucide",
    label: iconLibraries.lucide.title,
    description: "Clean open-source icons with a familiar line style.",
  },
  {
    value: "tabler",
    label: iconLibraries.tabler.title,
    description: "Geometric strokes and compact icon proportions.",
  },
  {
    value: "phosphor",
    label: iconLibraries.phosphor.title,
    description: "Balanced system with modern editorial feeling.",
  },
  {
    value: "remixicon",
    label: iconLibraries.remixicon.title,
    description: "Product-focused icon language with broad coverage.",
  },
  {
    value: "hugeicons",
    label: iconLibraries.hugeicons.title,
    description: "Dense and expressive icon set used by official presets.",
  },
]

export interface StylePreset {
  name: string
  title: string
  description: string
  style: StyleName
  font: FontName
  iconLibrary: IconLibraryName
}

export const PRESETS = [
  {
    name: "radix-vega",
    title: "Vega",
    description: "Vega / Lucide / Inter",
    style: "vega",
    font: "inter",
    iconLibrary: "lucide",
  },
  {
    name: "radix-nova",
    title: "Nova",
    description: "Nova / HugeIcons / Geist",
    style: "nova",
    font: "geist",
    iconLibrary: "hugeicons",
  },
  {
    name: "radix-maia",
    title: "Maia",
    description: "Maia / HugeIcons / Figtree",
    style: "maia",
    font: "figtree",
    iconLibrary: "hugeicons",
  },
  {
    name: "radix-lyra",
    title: "Lyra",
    description: "Lyra / Tabler / JetBrains Mono",
    style: "lyra",
    font: "jetbrains-mono",
    iconLibrary: "tabler",
  },
  {
    name: "radix-mira",
    title: "Mira",
    description: "Mira / HugeIcons / Inter",
    style: "mira",
    font: "inter",
    iconLibrary: "hugeicons",
  },
] as const satisfies readonly StylePreset[]

export type PresetName = (typeof PRESETS)[number]["name"]

interface StyleContextValue {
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

const STYLE_STORAGE_KEY = "boomskill-style"
const FONT_STORAGE_KEY = "boomskill-font"
const ICON_LIBRARY_STORAGE_KEY = "boomskill-icon-library"

const DEFAULT_STYLE: StyleName = "nova"
const DEFAULT_FONT: FontName = "geist"
const DEFAULT_ICON_LIBRARY: IconLibraryName = "hugeicons"

const StyleContext = createContext<StyleContextValue>({
  style: DEFAULT_STYLE,
  setStyle: () => {},
  font: DEFAULT_FONT,
  setFont: () => {},
  iconLibrary: DEFAULT_ICON_LIBRARY,
  setIconLibrary: () => {},
  presets: PRESETS,
  preset: "custom",
  applyPreset: () => {},
})

function isStyleName(value: string | null): value is StyleName {
  return value !== null && STYLE_NAMES.includes(value as StyleName)
}

function isFontName(value: string | null): value is FontName {
  return value !== null && FONT_OPTIONS.some((fontOption) => fontOption.value === value)
}

function isIconLibraryName(value: string | null): value is IconLibraryName {
  return value !== null && ICON_LIBRARY_OPTIONS.some((option) => option.value === value)
}

function getInitialStyle(): StyleName {
  if (typeof window === "undefined") {
    return DEFAULT_STYLE
  }

  const savedStyle = localStorage.getItem(STYLE_STORAGE_KEY)
  return isStyleName(savedStyle) ? savedStyle : DEFAULT_STYLE
}

function getInitialFont(style: StyleName): FontName {
  if (typeof window === "undefined") {
    return DEFAULT_FONT
  }

  const savedFont = localStorage.getItem(FONT_STORAGE_KEY)
  if (isFontName(savedFont)) {
    return savedFont
  }

  const presetForStyle = PRESETS.find((preset) => preset.style === style)
  return presetForStyle?.font ?? DEFAULT_FONT
}

function getInitialIconLibrary(style: StyleName): IconLibraryName {
  if (typeof window === "undefined") {
    return DEFAULT_ICON_LIBRARY
  }

  const savedIconLibrary = localStorage.getItem(ICON_LIBRARY_STORAGE_KEY)
  if (isIconLibraryName(savedIconLibrary)) {
    return savedIconLibrary
  }

  const presetForStyle = PRESETS.find((preset) => preset.style === style)
  return presetForStyle?.iconLibrary ?? DEFAULT_ICON_LIBRARY
}

interface DesignSystemState {
  style: StyleName
  font: FontName
  iconLibrary: IconLibraryName
}

function getInitialState(): DesignSystemState {
  const style = getInitialStyle()
  return {
    style,
    font: getInitialFont(style),
    iconLibrary: getInitialIconLibrary(style),
  }
}

export function StyleProvider({ children }: { children: ReactNode }) {
  const [designSystemState, setDesignSystemState] = useState<DesignSystemState>(getInitialState)
  const { style, font, iconLibrary } = designSystemState

  const setStyle = useCallback((nextStyle: StyleName) => {
    setDesignSystemState((previous) => ({ ...previous, style: nextStyle }))
    localStorage.setItem(STYLE_STORAGE_KEY, nextStyle)
  }, [])

  const setFont = useCallback((nextFont: FontName) => {
    setDesignSystemState((previous) => ({ ...previous, font: nextFont }))
    localStorage.setItem(FONT_STORAGE_KEY, nextFont)
  }, [])

  const setIconLibrary = useCallback((nextIconLibrary: IconLibraryName) => {
    setDesignSystemState((previous) => ({ ...previous, iconLibrary: nextIconLibrary }))
    localStorage.setItem(ICON_LIBRARY_STORAGE_KEY, nextIconLibrary)
  }, [])

  const applyPreset = useCallback((presetName: PresetName) => {
    const preset = PRESETS.find((currentPreset) => currentPreset.name === presetName)
    if (!preset) {
      return
    }

    setDesignSystemState({
      style: preset.style,
      font: preset.font,
      iconLibrary: preset.iconLibrary,
    })

    localStorage.setItem(STYLE_STORAGE_KEY, preset.style)
    localStorage.setItem(FONT_STORAGE_KEY, preset.font)
    localStorage.setItem(ICON_LIBRARY_STORAGE_KEY, preset.iconLibrary)
  }, [])

  useLayoutEffect(() => {
    const body = document.body
    const classesToRemove: string[] = []

    body.classList.forEach((className) => {
      if (className.startsWith("style-")) {
        classesToRemove.push(className)
      }
    })

    if (classesToRemove.length) {
      body.classList.remove(...classesToRemove)
    }

    body.classList.add(`style-${style}`)
  }, [style])

  useLayoutEffect(() => {
    const fontOption = FONT_OPTIONS.find((currentFont) => currentFont.value === font)
    if (!fontOption) {
      return
    }

    const rootElement = document.documentElement
    rootElement.style.setProperty("--font-sans", fontOption.family)
    rootElement.dataset.font = font
  }, [font])

  useLayoutEffect(() => {
    document.documentElement.dataset.iconLibrary = iconLibrary
  }, [iconLibrary])

  const preset = useMemo<PresetName | "custom">(() => {
    const matchedPreset = PRESETS.find(
      (currentPreset) =>
        currentPreset.style === style &&
        currentPreset.font === font &&
        currentPreset.iconLibrary === iconLibrary
    )
    return matchedPreset?.name ?? "custom"
  }, [style, font, iconLibrary])

  const value = useMemo(
    () => ({
      style,
      setStyle,
      font,
      setFont,
      iconLibrary,
      setIconLibrary,
      presets: PRESETS,
      preset,
      applyPreset,
    }),
    [style, setStyle, font, setFont, iconLibrary, setIconLibrary, preset, applyPreset]
  )

  return <StyleContext.Provider value={value}>{children}</StyleContext.Provider>
}

export function useStyle() {
  return useContext(StyleContext)
}
