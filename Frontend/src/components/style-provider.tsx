import {
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useMemo,
  useState,
} from "react"

import { StyleContext } from "@/components/style-context"
import {
  DEFAULT_UI_SCALE,
  FONT_OPTIONS,
  ICON_LIBRARY_OPTIONS,
  PRESETS,
  STYLE_NAMES,
  UI_SCALE_OPTIONS,
  type FontName,
  type IconLibraryName,
  type PresetName,
  type StyleName,
  type UiScale,
} from "@/components/style-options"
import {
  boomflowApi,
  isNativeBridgeAvailable,
} from "@/features/boomflow/api/boomflow-api"

const STYLE_STORAGE_KEY = "boomflow-style"
const FONT_STORAGE_KEY = "boomflow-font"
const ICON_LIBRARY_STORAGE_KEY = "boomflow-icon-library"
const UI_SCALE_STORAGE_KEY = "boomflow-ui-scale"

const DEFAULT_STYLE: StyleName = "nova"
const DEFAULT_FONT: FontName = "inter"
const DEFAULT_ICON_LIBRARY: IconLibraryName = "hugeicons"

function isStyleName(value: string | null): value is StyleName {
  return value !== null && STYLE_NAMES.includes(value as StyleName)
}

function isFontName(value: string | null): value is FontName {
  return value !== null && FONT_OPTIONS.some((fontOption) => fontOption.value === value)
}

function isIconLibraryName(value: string | null): value is IconLibraryName {
  return value !== null && ICON_LIBRARY_OPTIONS.some((option) => option.value === value)
}

function parseUiScale(value: string | null): UiScale | null {
  if (value === null) {
    return null
  }
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) {
    return null
  }
  const matched = UI_SCALE_OPTIONS.find((option) => Math.abs(option.value - numeric) < 1e-6)
  return matched ? matched.value : null
}

function getInitialUiScale(): UiScale {
  if (typeof window === "undefined") {
    return DEFAULT_UI_SCALE
  }

  try {
    return parseUiScale(localStorage.getItem(UI_SCALE_STORAGE_KEY)) ?? DEFAULT_UI_SCALE
  } catch {
    return DEFAULT_UI_SCALE
  }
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
  uiScale: UiScale
}

function getInitialState(): DesignSystemState {
  const style = getInitialStyle()
  return {
    style,
    font: getInitialFont(style),
    iconLibrary: getInitialIconLibrary(style),
    uiScale: getInitialUiScale(),
  }
}

export function StyleProvider({ children }: { children: ReactNode }) {
  const [designSystemState, setDesignSystemState] = useState<DesignSystemState>(getInitialState)
  const { style, font, iconLibrary, uiScale } = designSystemState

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

  const setUiScale = useCallback((nextScale: UiScale) => {
    setDesignSystemState((previous) => ({ ...previous, uiScale: nextScale }))
    try {
      localStorage.setItem(UI_SCALE_STORAGE_KEY, String(nextScale))
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [])

  const applyPreset = useCallback((presetName: PresetName) => {
    const preset = PRESETS.find((currentPreset) => currentPreset.name === presetName)
    if (!preset) {
      return
    }

    setDesignSystemState((previous) => ({
      ...previous,
      style: preset.style,
      font: preset.font,
      iconLibrary: preset.iconLibrary,
    }))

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

  useLayoutEffect(() => {
    const rootElement = document.documentElement
    rootElement.dataset.uiScale = String(uiScale)

    if (isNativeBridgeAvailable()) {
      rootElement.style.zoom = ""
      void boomflowApi.setWindowZoom(uiScale).catch(() => {
        // Fallback to CSS zoom if native webview zoom is unavailable
        rootElement.style.zoom = uiScale === DEFAULT_UI_SCALE ? "" : String(uiScale)
      })
      return
    }

    rootElement.style.zoom = uiScale === DEFAULT_UI_SCALE ? "" : String(uiScale)
  }, [uiScale])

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
      uiScale,
      setUiScale,
      presets: PRESETS,
      preset,
      applyPreset,
    }),
    [style, setStyle, font, setFont, iconLibrary, setIconLibrary, uiScale, setUiScale, preset, applyPreset]
  )

  return <StyleContext.Provider value={value}>{children}</StyleContext.Provider>
}

