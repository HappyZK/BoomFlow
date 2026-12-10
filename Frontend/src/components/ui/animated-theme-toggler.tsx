"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder"
import { useTheme } from "next-themes"
import { flushSync } from "react-dom"

import { cn } from "@/lib/utils"

interface AnimatedThemeTogglerProps extends React.ComponentPropsWithoutRef<"button"> {
  duration?: number
}

export const AnimatedThemeToggler = ({
  className,
  duration = 400,
  ...props
}: AnimatedThemeTogglerProps) => {
  const { setTheme } = useTheme()
  const [isDark, setIsDark] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const updateTheme = () => {
      setIsDark(document.documentElement.classList.contains("dark"))
    }

    updateTheme()

    const observer = new MutationObserver(updateTheme)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    })

    return () => observer.disconnect()
  }, [])

  const toggleTheme = useCallback(async () => {
    if (!buttonRef.current) return

    const nextIsDark = !isDark
    const nextTheme = nextIsDark ? "dark" : "light"

    await document.startViewTransition(() => {
      flushSync(() => {
        setIsDark(nextIsDark)
        document.documentElement.classList.toggle("dark", nextIsDark)
        setTheme(nextTheme)
      })
    }).ready

    const { top, left, width, height } =
      buttonRef.current.getBoundingClientRect()
    const x = left + width / 2
    const y = top + height / 2
    const maxRadius = Math.hypot(
      Math.max(left, window.innerWidth - left),
      Math.max(top, window.innerHeight - top)
    )

    document.documentElement.animate(
      {
        clipPath: [
          `circle(0px at ${x}px ${y}px)`,
          `circle(${maxRadius}px at ${x}px ${y}px)`,
        ],
      },
      {
        duration,
        easing: "ease-in-out",
        pseudoElement: "::view-transition-new(root)",
      }
    )
  }, [isDark, duration, setTheme])

  return (
    <button
      {...props}
      ref={buttonRef}
      onClick={toggleTheme}
      className={cn(className)}
    >
      {isDark ? <IconPlaceholder lucide="Sun" hugeicons="Sun03Icon" remixicon="RiSunLine" /> : <IconPlaceholder lucide="Moon" hugeicons="Moon02Icon" remixicon="RiMoonLine" />}
      <span className="sr-only">Toggle theme</span>
    </button>
  )
}
