import type { CSSProperties } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder"
import { Button } from "@/components/ui/button";
import { AnimatedThemeToggler } from "@/components/ui/animated-theme-toggler"
import { useAppStore } from "@/features/boomflow/store";
import { Separator } from "@/components/ui/separator"
import {
  HOME_ROUTE_PATH,
  SETTINGS_ROUTE_PATH,
  resolveAppRouteState
} from "@/features/boomflow/router";
import boomFlowLogo from "@/assets/boomflow.svg";

const DRAG_STYLE = { WebkitAppRegion: "drag" } as CSSProperties;
const NO_DRAG_STYLE = { WebkitAppRegion: "no-drag" } as CSSProperties;

export function AppHeader() {
  const { t } = useTranslation("header-footer");
  const location = useLocation();
  const navigate = useNavigate();

  const alwaysOnTop = useAppStore((s) => s.alwaysOnTop);
  const bridgeAvailable = useAppStore((s) => s.bridgeAvailable);
  const busy = useAppStore((s) => s.busy);
  const { toggleAlwaysOnTop, minimizeWindow, closeWindow } = useAppStore.getState();

  const { currentView } = resolveAppRouteState(location.pathname);
  const showWindowControls = bridgeAvailable;

  function toggleSettingsView(): void {
    navigate(currentView === "settings" ? HOME_ROUTE_PATH : SETTINGS_ROUTE_PATH);
  }

  const appTitle = showWindowControls ? t("boomflow") : t("boomflowWebPreview");
  const headerStyle = showWindowControls ? DRAG_STYLE : undefined;
  const controlsStyle = showWindowControls ? NO_DRAG_STYLE : undefined;

  return (
    <header
      style={headerStyle}
    >
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
        <div className="flex items-center gap-2">
          <img
            src={boomFlowLogo}
            alt="BoomFlow Logo"
            className="h-6 w-auto select-none dark:invert"
            draggable={false}
          />
          <p className="select-none font-semibold">{appTitle}</p>
        </div>
        <div className="flex items-center gap-2" style={controlsStyle}>

          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={toggleSettingsView}
            title={currentView === "settings" ? t("backToHome") : t("openSettings")}
            aria-pressed={currentView === "settings"}
          >
            <IconPlaceholder
              lucide="SettingsIcon"
              hugeicons="SettingsIcon"
              remixicon="RiSettingsLine"
            />
          </Button>

          <Button asChild type="button" variant="outline" size="icon" title={t("toggleTheme")}>
            <AnimatedThemeToggler />
          </Button>

          {showWindowControls ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => void toggleAlwaysOnTop()}
                title={alwaysOnTop ? t("disableAlwaysOnTop") : t("enableAlwaysOnTop")}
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
                title={t("minimize")}
              >
                <IconPlaceholder lucide="Minus" hugeicons="MinusSignIcon" remixicon="RiSubtractLine" />
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="icon"
                disabled={busy}
                onClick={() => void closeWindow()}
                title={t("close")}
              >
                <IconPlaceholder lucide="X" hugeicons="Cancel01Icon" remixicon="RiCloseLine" />
              </Button>
            </>
          ) : null}
        </div>
      </div>
      <Separator />
    </header>
  );
}
