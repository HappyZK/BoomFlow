import type { CSSProperties } from "react";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder"
import type { AppView, ThemeMode } from "@/features/boomskill/types";
import { Button } from "@/components/ui/button";

import { AnimatedThemeToggler } from "@/components/ui/animated-theme-toggler"

const DRAG_STYLE = { WebkitAppRegion: "drag" } as CSSProperties;
const NO_DRAG_STYLE = { WebkitAppRegion: "no-drag" } as CSSProperties;

interface AppHeaderProps {
  currentView: AppView;
  theme: ThemeMode;
  alwaysOnTop: boolean;
  showWindowControls: boolean;
  toggleAlwaysOnTop: () => Promise<void>;
  toggleTheme: () => void;
  toggleSettingsView: () => void;
  minimizeWindow: () => Promise<void>;
  busy: boolean;
  closeWindow: () => Promise<void>;
}

export function AppHeader({
  currentView,
  theme: _theme,
  alwaysOnTop,
  showWindowControls,
  toggleAlwaysOnTop,
  toggleTheme: _toggleTheme,
  toggleSettingsView,
  minimizeWindow,
  busy,
  closeWindow
}: AppHeaderProps) {
  const appTitle = showWindowControls ? "BoomSkill Desktop" : "BoomSkill Web Preview";
  const headerStyle = showWindowControls ? DRAG_STYLE : undefined;
  const controlsStyle = showWindowControls ? NO_DRAG_STYLE : undefined;

  return (
    <header
      // className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60"
      className="border-b"
      style={headerStyle}
    >
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
        <div className="flex items-center gap-3">
          <p className="select-none text-sm font-semibold">{appTitle}</p>
        </div>
        <div className="flex items-center gap-2" style={controlsStyle}>

          <Button asChild type="button" variant="outline" size="icon" title="Toggle theme">
            <AnimatedThemeToggler />
            {/* <Button type="button" variant="outline" size="icon" onClick={toggleTheme} title="Toggle theme"> */}
            {/* {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />} */}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={toggleSettingsView}
            title={currentView === "settings" ? "Back to home" : "Open settings"}
            aria-pressed={currentView === "settings"}
          >
            <IconPlaceholder
              lucide="SettingsIcon"
              hugeicons="SettingsIcon"
              remixicon="RiSettingsLine"
            />
          </Button>
          {showWindowControls ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => void toggleAlwaysOnTop()}
                title={alwaysOnTop ? "Disable always on top" : "Enable always on top"}
                aria-pressed={alwaysOnTop}
              >
                {alwaysOnTop ? <IconPlaceholder lucide="PinOff" hugeicons="PinOffIcon" remixicon="RiUnpinLine" /> : <IconPlaceholder lucide="Pin" hugeicons="PinIcon" remixicon="RiPushpinLine" />}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                disabled={busy}
                onClick={() => void minimizeWindow()}
                title="Minimize"
              >
                <IconPlaceholder lucide="Minus" hugeicons="MinusSignIcon" remixicon="RiSubtractLine" />
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="icon"
                disabled={busy}
                onClick={() => void closeWindow()}
                title="Close"
              >
                <IconPlaceholder lucide="X" hugeicons="Cancel01Icon" remixicon="RiCloseLine" />
              </Button>
            </>
          ) : null}
        </div>
      </div>
    </header>
  );
}
