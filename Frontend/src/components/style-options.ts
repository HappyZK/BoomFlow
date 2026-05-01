import { iconLibraries, type IconLibraryName as ShadcnIconLibraryName } from "shadcn/icons"

export const STYLE_NAMES = ["nova", "vega", "lyra", "maia", "mira", "luma", "sera"] as const
export type StyleName = (typeof STYLE_NAMES)[number]

export const FONT_OPTIONS = [
  {
    value: "inter",
    label: "Inter",
    family:
      '"Inter", "Segoe UI", "Microsoft YaHei UI", "PingFang SC", sans-serif',
  },
  {
    value: "figtree",
    label: "Figtree",
    family:
      '"Figtree", "Inter", "Segoe UI", "Microsoft YaHei UI", sans-serif',
  },
  {
    value: "jetbrains-mono",
    label: "JetBrains Mono",
    family:
      '"JetBrains Mono", "Consolas", "SFMono-Regular", "Microsoft YaHei Mono", monospace',
  },
] as const

export type FontName = (typeof FONT_OPTIONS)[number]["value"]

export type IconLibraryName = Extract<
  ShadcnIconLibraryName,
  "lucide" | "remixicon" | "hugeicons" | "tabler" | "phosphor"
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
  {
    value: "tabler",
    label: iconLibraries.tabler.title,
    description: "Pixel-perfect icons with consistent 24x24 grid.",
  },
  {
    value: "phosphor",
    label: iconLibraries.phosphor.title,
    description: "Flexible icon family with six weights.",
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
  {
    name: "radix-sera",
    title: "Sera",
    description: "Sera / Lucide / Inter",
    style: "sera",
    font: "inter",
    iconLibrary: "lucide",
  },
] as const satisfies readonly StylePreset[]

export type PresetName = (typeof PRESETS)[number]["name"]
