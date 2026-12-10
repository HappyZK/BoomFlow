import { iconLibraries, type IconLibraryName as ShadcnIconLibraryName } from "shadcn/icons"

export const STYLE_NAMES = ["nova", "vega", "lyra", "maia", "mira", "luma"] as const
export type StyleName = (typeof STYLE_NAMES)[number]

export const FONT_OPTIONS = [
  {
    value: "inter",
    label: "Inter",
    family:
      '"Inter", "Segoe UI", "Noto Sans SC", "Microsoft YaHei UI", sans-serif',
  },
  {
    value: "figtree",
    label: "Figtree",
    family:
      '"Figtree", "Segoe UI", "DengXian", "Noto Sans SC", "Microsoft YaHei UI", sans-serif',
  },
  {
    value: "jetbrains-mono",
    label: "JetBrains Mono",
    family:
      '"JetBrains Mono", "Consolas", "Microsoft YaHei UI", "Noto Sans SC", monospace',
  },
] as const

export type FontName = (typeof FONT_OPTIONS)[number]["value"]

export type IconLibraryName = Extract<
  ShadcnIconLibraryName,
  "lucide" | "remixicon" | "hugeicons"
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
    description: "Nova / HugeIcons / Inter",
    style: "nova",
    font: "inter",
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
    name: "radix-luma",
    title: "Luma",
    description: "Luma / HugeIcons / Figtree",
    style: "luma",
    font: "figtree",
    iconLibrary: "hugeicons",
  },
  {
    name: "radix-lyra",
    title: "Lyra",
    description: "Lyra / Remixicon / JetBrains Mono",
    style: "lyra",
    font: "jetbrains-mono",
    iconLibrary: "remixicon",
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
