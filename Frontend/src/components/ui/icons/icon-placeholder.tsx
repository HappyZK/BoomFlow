import { Suspense } from "react"

import { type IconLibraryName, useStyle } from "@/components/style-provider"
import { IconLucide } from "./icon-lucide"
import { IconHugeicons } from "./icon-hugeicons"
import { IconRemixicon } from "./icon-remixicon"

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
    <Suspense fallback={null}>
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
