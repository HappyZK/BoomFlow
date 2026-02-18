import { House, Moon, Pin, Settings, Sun, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function AppHeader({
  status,
  statusVariant,
  currentView,
  setCurrentView,
  theme,
  toggleTheme,
  alwaysOnTop,
  busy,
  toggleAlwaysOnTop,
  closeWindow
}) {
  return (
    <header
      className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60"
      style={{ WebkitAppRegion: "drag" }}
    >
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
        <div className="flex items-center gap-3" style={{ WebkitAppRegion: "no-drag" }}>
          <p className="text-sm font-semibold">GTOpen Desktop</p>
          <Badge variant={statusVariant}>{status}</Badge>
          <div className="flex items-center gap-1 rounded-md border p-1">
            <Button
              type="button"
              size="sm"
              variant={currentView === "home" ? "secondary" : "ghost"}
              onClick={() => setCurrentView("home")}
            >
              <House className="h-4 w-4" />
              Home
            </Button>
            <Button
              type="button"
              size="sm"
              variant={currentView === "settings" ? "secondary" : "ghost"}
              onClick={() => setCurrentView("settings")}
            >
              <Settings className="h-4 w-4" />
              Settings
            </Button>
          </div>
        </div>
        <div className="flex items-center gap-2" style={{ WebkitAppRegion: "no-drag" }}>
          <Button type="button" variant="outline" size="icon" onClick={toggleTheme} title="Toggle theme">
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
          <Button
            type="button"
            variant={alwaysOnTop ? "secondary" : "outline"}
            size="icon"
            disabled={busy}
            onClick={toggleAlwaysOnTop}
            title={alwaysOnTop ? "Unpin top" : "Pin top"}
          >
            <Pin className="h-4 w-4" />
          </Button>
          <Button type="button" variant="destructive" size="icon" disabled={busy} onClick={closeWindow} title="Close">
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </header>
  );
}
