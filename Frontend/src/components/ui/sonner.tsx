"use client"

import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder"
import { cn } from "@/lib/utils"
import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const Toaster = ({ icons, style, toastOptions, ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      icons={{
        success: (
          <IconPlaceholder
            lucide="CircleCheckIcon"
            hugeicons="CheckmarkCircle02Icon"
            remixicon="RiCheckboxCircleLine"
            className="size-4"
          />
        ),
        info: (
          <IconPlaceholder
            lucide="InfoIcon"
            hugeicons="InformationCircleIcon"
            remixicon="RiInformationLine"
            className="size-4"
          />
        ),
        warning: (
          <IconPlaceholder
            lucide="TriangleAlertIcon"
            hugeicons="Alert02Icon"
            remixicon="RiErrorWarningLine"
            className="size-4"
          />
        ),
        error: (
          <IconPlaceholder
            lucide="OctagonXIcon"
            hugeicons="MultiplicationSignCircleIcon"
            remixicon="RiCloseCircleLine"
            className="size-4"
          />
        ),
        loading: (
          <IconPlaceholder
            lucide="Loader2Icon"
            hugeicons="Loading03Icon"
            remixicon="RiLoaderLine"
            className="size-4 animate-spin"
          />
        ),
        close: (
          <IconPlaceholder
            lucide="XIcon"
            hugeicons="Cancel01Icon"
            remixicon="RiCloseLine"
            className="size-3"
          />
        ),
        ...icons,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
          ...style,
        } as React.CSSProperties
      }
      toastOptions={{
        ...toastOptions,
        classNames: {
          ...toastOptions?.classNames,
          toast: cn("cn-toast", toastOptions?.classNames?.toast),
          closeButton: cn("cn-toast-close", toastOptions?.classNames?.closeButton),
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
