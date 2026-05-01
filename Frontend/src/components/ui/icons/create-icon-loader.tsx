/* eslint-disable @typescript-eslint/no-explicit-any */
import { use } from "react"
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react"

const iconPromiseCaches = new Map<string, Map<string, Promise<any>>>()
const moduleCaches = new Map<string, Record<string, any>>()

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
    tabler: () => import("./__tabler__"),
    phosphor: () => import("./__phosphor__"),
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

    // If the module is already loaded, resolve the icon synchronously
    // to avoid Suspense flash when switching between icon names
    const cachedModule = moduleCaches.get(libraryName)
    if (cachedModule) {
      const iconData = cachedModule[name] || null
      if (!iconData) return null
      if (isIconData(iconData)) {
        return <HugeiconsIcon icon={iconData} strokeWidth={hugeiconsStrokeWidth} {...props} />
      }
      const IconComponent = iconData
      return <IconComponent strokeWidth={strokeWidth} {...props} />
    }

    if (!cache.has(name)) {
      const load = loaders[libraryName]
      if (!load) return null
      const promise = load().then((mod) => {
        moduleCaches.set(libraryName, mod as Record<string, any>)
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
