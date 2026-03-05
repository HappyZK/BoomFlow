/* eslint-disable @typescript-eslint/no-explicit-any */
import { use } from "react"
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react"

const iconPromiseCaches = new Map<string, Map<string, Promise<any>>>()

function getCache(libraryName: string) {
  if (!iconPromiseCaches.has(libraryName)) {
    iconPromiseCaches.set(libraryName, new Map())
  }
  return iconPromiseCaches.get(libraryName)!
}

function isIconData(data: any): data is IconSvgElement {
  return Array.isArray(data)
}

export function createIconLoader(libraryName: string) {
  const cache = getCache(libraryName)

  const loaders: Record<string, () => Promise<any>> = {
    lucide: () => import("./__lucide__"),
    hugeicons: () => import("./__hugeicons__"),
    remixicon: () => import("./__remixicon__"),
  }

  return function IconLoader({
    name,
    strokeWidth = 2,
    ...props
  }: {
    name: string
  } & React.ComponentProps<"svg">) {
    const normalizedStrokeWidth =
      typeof strokeWidth === "number"
        ? strokeWidth
        : typeof strokeWidth === "string"
          ? Number(strokeWidth)
          : undefined

    const hugeiconsStrokeWidth =
      normalizedStrokeWidth !== undefined && !Number.isNaN(normalizedStrokeWidth)
        ? normalizedStrokeWidth
        : undefined

    if (!cache.has(name)) {
      const load = loaders[libraryName]
      if (!load) return null
      const promise = load().then((mod) => {
        const icon = mod[name as keyof typeof mod]
        return icon || null
      })
      cache.set(name, promise)
    }

    const iconData = use(cache.get(name)!)

    if (!iconData) {
      return null
    }

    if (isIconData(iconData)) {
      return <HugeiconsIcon icon={iconData} strokeWidth={hugeiconsStrokeWidth} {...props} />
    }

    const IconComponent = iconData
    return <IconComponent strokeWidth={strokeWidth} {...props} />
  }
}
