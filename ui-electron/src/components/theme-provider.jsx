import { createContext, useContext, useMemo, useState, useEffect, useCallback } from "react";

const DEFAULT_THEME = "system";
const DEFAULT_STORAGE_KEY = "theme";
const THEME_VALUES = ["light", "dark", "system"];
const LIGHT_DARK_VALUES = ["light", "dark"];

const ThemeProviderContext = createContext({
  theme: DEFAULT_THEME,
  resolvedTheme: "light",
  setTheme: () => {}
});

function resolveSystemTheme() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function sanitizeTheme(value, fallback = DEFAULT_THEME) {
  return THEME_VALUES.includes(value) ? value : fallback;
}

function sanitizeLightDark(value, fallback = "light") {
  return LIGHT_DARK_VALUES.includes(value) ? value : fallback;
}

function disableTransitionsTemporarily() {
  if (typeof document === "undefined") {
    return () => {};
  }
  const style = document.createElement("style");
  style.appendChild(
    document.createTextNode("*{-webkit-transition:none!important;transition:none!important}")
  );
  document.head.appendChild(style);
  void window.getComputedStyle(document.body);
  return () => {
    window.requestAnimationFrame(() => {
      style.remove();
    });
  };
}

export function ThemeProvider({
  children,
  defaultTheme = DEFAULT_THEME,
  storageKey = DEFAULT_STORAGE_KEY,
  enableSystem = true,
  disableTransitionOnChange = false
}) {
  const [theme, setThemeState] = useState(() => {
    if (typeof window === "undefined") {
      return sanitizeTheme(defaultTheme);
    }
    const stored = window.localStorage.getItem(storageKey);
    return sanitizeTheme(stored || defaultTheme);
  });
  const [resolvedTheme, setResolvedTheme] = useState("light");

  const applyTheme = useCallback(
    (nextTheme) => {
      if (typeof document === "undefined") {
        return "light";
      }
      const root = document.documentElement;
      const normalizedTheme = sanitizeTheme(nextTheme);
      const computedTheme =
        normalizedTheme === "system" && enableSystem ? resolveSystemTheme() : normalizedTheme;
      const safeTheme = sanitizeLightDark(computedTheme, "light");
      root.classList.remove("light", "dark");
      root.classList.add(safeTheme);
      return safeTheme;
    },
    [enableSystem]
  );

  const setTheme = useCallback(
    (nextTheme) => {
      const normalizedTheme =
        typeof nextTheme === "function" ? sanitizeTheme(nextTheme(theme), theme) : sanitizeTheme(nextTheme, theme);
      window.localStorage.setItem(storageKey, normalizedTheme);
      setThemeState(normalizedTheme);
    },
    [storageKey, theme]
  );

  useEffect(() => {
    const restoreTransitions = disableTransitionOnChange ? disableTransitionsTemporarily() : () => {};
    const nextResolvedTheme = applyTheme(theme);
    setResolvedTheme(nextResolvedTheme);
    restoreTransitions();

    if (!enableSystem || theme !== "system" || typeof window.matchMedia !== "function") {
      return;
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = () => {
      const systemResolved = applyTheme("system");
      setResolvedTheme(systemResolved);
    };

    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", handleChange);
      return () => media.removeEventListener("change", handleChange);
    }

    media.addListener(handleChange);
    return () => media.removeListener(handleChange);
  }, [applyTheme, disableTransitionOnChange, enableSystem, theme]);

  const value = useMemo(
    () => ({
      theme,
      resolvedTheme,
      setTheme
    }),
    [theme, resolvedTheme, setTheme]
  );

  return <ThemeProviderContext.Provider value={value}>{children}</ThemeProviderContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeProviderContext);
}
