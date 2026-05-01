import { Suspense } from "react"

import { type IconLibraryName } from "@/components/style-options"
import { useStyle } from "@/components/style-context"
import { IconLucide } from "./icon-lucide"
import { IconHugeicons } from "./icon-hugeicons"
import { IconRemixicon } from "./icon-remixicon"
import { IconTabler } from "./icon-tabler"
import { IconPhosphor } from "./icon-phosphor"

export function IconPlaceholder({
  ...props
}: {
  [K in IconLibraryName]?: string
} & React.ComponentProps<"svg">) {
  const { iconLibrary } = useStyle()
  const iconName = props[iconLibrary]

  if (!iconName) {
    return null
  }

  return (
    <Suspense fallback={null}>
      {iconLibrary === "lucide" && <IconLucide name={iconName} {...props} />}
      {iconLibrary === "hugeicons" && (
        <IconHugeicons name={iconName} {...props} />
      )}
      {iconLibrary === "remixicon" && (
        <IconRemixicon name={iconName} {...props} />
      )}
      {iconLibrary === "tabler" && <IconTabler name={iconName} {...props} />}
      {iconLibrary === "phosphor" && (
        <IconPhosphor name={iconName} {...props} />
      )}
    </Suspense>
  )
}
