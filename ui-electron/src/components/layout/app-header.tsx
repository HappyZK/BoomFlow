import { Minus, Moon, Pin, PinOff, Settings, Sun, X } from "lucide-react";
import type { CSSProperties } from "react";
import { Button } from "@/components/ui/button";

const DRAG_STYLE = { WebkitAppRegion: "drag" } as CSSProperties;
const NO_DRAG_STYLE = { WebkitAppRegion: "no-drag" } as CSSProperties;

export function AppHeader({
  currentView,
  theme,
  alwaysOnTop,
  toggleAlwaysOnTop,
  toggleTheme,
  toggleSettingsView,
  minimizeWindow,
  busy,
  closeWindow
}) {
  return (
    <header
      className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60"
      style={DRAG_STYLE}
    >
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
        <div className="flex items-center gap-3">
          <p className="select-none text-sm font-semibold">BoomSkill Desktop</p>
        </div>
        <div className="flex items-center gap-2" style={NO_DRAG_STYLE}>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={toggleAlwaysOnTop}
            title={alwaysOnTop ? "Disable always on top" : "Enable always on top"}
            aria-pressed={alwaysOnTop}
          >
            {alwaysOnTop ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
          </Button>
          <Button type="button" variant="outline" size="icon" onClick={toggleTheme} title="Toggle theme">
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={toggleSettingsView}
            title={currentView === "settings" ? "Back to home" : "Open settings"}
            aria-pressed={currentView === "settings"}
          >
            <Settings className="h-4 w-4" />
          </Button>
          <Button type="button" variant="outline" size="icon" disabled={busy} onClick={minimizeWindow} title="Minimize">
            <Minus className="h-4 w-4" />
          </Button>
          <Button type="button" variant="destructive" size="icon" disabled={busy} onClick={closeWindow} title="Close">
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </header>
  );
}
