"use client"

import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder"
import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      icons={{
        success: <IconPlaceholder lucide="CircleCheckIcon" hugeicons="CheckmarkCircle01Icon" remixicon="RiCheckboxCircleLine" />,
        info: <IconPlaceholder lucide="InfoIcon" hugeicons="InformationCircleIcon" remixicon="RiInformationLine" />,
        warning: <IconPlaceholder lucide="TriangleAlertIcon" hugeicons="AlertCircleIcon" remixicon="RiAlertLine" />,
        error: <IconPlaceholder lucide="OctagonXIcon" hugeicons="CancelCircleIcon" remixicon="RiCloseCircleLine" />,
        loading: <IconPlaceholder lucide="Loader2Icon" hugeicons="Loading03Icon" remixicon="RiLoader4Line" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
