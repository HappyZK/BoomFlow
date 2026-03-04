import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from "react"

export const STYLE_NAMES = ["nova", "vega", "lyra", "maia", "mira"] as const
export type StyleName = (typeof STYLE_NAMES)[number]

interface StyleContextValue {
  style: StyleName
  setStyle: (style: StyleName) => void
}

const STORAGE_KEY = "boomskill-style"
const DEFAULT_STYLE: StyleName = "nova"

const StyleContext = createContext<StyleContextValue>({
  style: DEFAULT_STYLE,
  setStyle: () => {},
})

function isStyleName(value: string | null): value is StyleName {
  return value !== null && STYLE_NAMES.includes(value as StyleName)
}

function getInitialStyle(): StyleName {
  if (typeof window === "undefined") {
    return DEFAULT_STYLE
  }

  const savedStyle = localStorage.getItem(STORAGE_KEY)
  return isStyleName(savedStyle) ? savedStyle : DEFAULT_STYLE
}

export function StyleProvider({ children }: { children: ReactNode }) {
  const [style, setStyleState] = useState<StyleName>(getInitialStyle)

  const setStyle = useCallback((nextStyle: StyleName) => {
    setStyleState(nextStyle)
    localStorage.setItem(STORAGE_KEY, nextStyle)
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

  const value = useMemo(() => ({ style, setStyle }), [style, setStyle])

  return <StyleContext.Provider value={value}>{children}</StyleContext.Provider>
}

export function useStyle() {
  return useContext(StyleContext)
}
