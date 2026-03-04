import { lazy, Suspense } from "react"
import { SquareIcon } from "lucide-react"

import { type IconLibraryName, useStyle } from "@/components/style-provider"

const IconLucide = lazy(() =>
  import("./icon-lucide").then((mod) => ({ default: mod.IconLucide }))
)

const IconHugeicons = lazy(() =>
  import("./icon-hugeicons").then((mod) => ({ default: mod.IconHugeicons }))
)

const IconRemixicon = lazy(() =>
  import("./icon-remixicon").then((mod) => ({ default: mod.IconRemixicon }))
)

export function IconPlaceholder({
  ...props
}: {
  [K in IconLibraryName]: string
} & React.ComponentProps<"svg">) {
  const { iconLibrary } = useStyle()
  const iconName = props[iconLibrary]

  if (!iconName) {
    return null
  }

  return (
    <Suspense fallback={<SquareIcon {...props} />}>
      {iconLibrary === "lucide" && <IconLucide name={iconName} {...props} />}
      {iconLibrary === "hugeicons" && (
        <IconHugeicons name={iconName} {...props} />
      )}
      {iconLibrary === "remixicon" && (
        <IconRemixicon name={iconName} {...props} />
      )}
    </Suspense>
  )
}
