import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { ErrorBoundary } from "@/components/error-boundary";
import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { OtaUpdateDialog } from "@/features/boomflow/components/ota-update-dialog";
import { StartupBridgeSetupDialog } from "@/features/boomflow/components/startup-bridge-setup-dialog";
import { AppFooter } from "@/features/boomflow/layout/app-footer";
import { AppHeader } from "@/features/boomflow/layout/app-header";
import {
  HOME_ROUTE_PATH,
  resolveAppRouteState
} from "@/features/boomflow/router";
import { useAppStore } from "@/features/boomflow/store";
import { useResourceUpdateStore } from "@/features/boomflow/stores/resource-update-store";
import { resolveError } from "@/features/boomflow/utils";
import { AppContent } from "@/features/boomflow/views/app-content";

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [settingsReady, setSettingsReady] = useState(false);

  const bridgeAvailable = useAppStore((s) => s.bridgeAvailable);
  const resourceUpdateStatus = useResourceUpdateStore((s) => s.resourceUpdateStatus);
  const applyResourceUpdate = useResourceUpdateStore((s) => s.applyResourceUpdate);

  const {
    loadSettings,
    loadWindowState,
    appendLog
  } = useAppStore.getState();

  const routeState = useMemo(
    () => resolveAppRouteState(location.pathname),
    [location.pathname]
  );
  const { currentView, selectedToolId, isKnownRoute } = routeState;

  useEffect(() => {
    if (!isKnownRoute) {
      navigate(HOME_ROUTE_PATH, { replace: true });
    }
  }, [isKnownRoute, navigate]);

  useEffect(() => {
    let disposeLog: (() => void) | null = null;
    let disposeResourceUpdate: (() => void) | null = null;

    if (bridgeAvailable) {
      const api = boomflowApi;
      disposeLog = api.onLog((line: unknown) => {
        useAppStore.getState().appendLog(String(line));
      });
      disposeResourceUpdate = api.onResourceUpdateStatus((status: unknown) => {
        useResourceUpdateStore
          .getState()
          .setResourceUpdateStatus(
            status as import("@/features/boomflow/types").ResourceUpdateStatus
          );
      });
    }

    async function bootstrap(): Promise<void> {
      try {
        await loadSettings();
        setSettingsReady(true);
        if (!bridgeAvailable) {
          appendLog("[info] Running in browser preview mode without desktop bridge.");
          return;
        }
        await loadWindowState();
      } catch (error) {
        setSettingsReady(true);
        const resolved = resolveError(error, "BOOTSTRAP_ERROR");
        useAppStore
          .getState()
          .appendLog(`[error][${resolved.code}] ${resolved.message}`);
      }
    }

    void bootstrap();

    return () => {
      if (disposeLog) disposeLog();
      if (disposeResourceUpdate) disposeResourceUpdate();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="relative flex h-screen flex-col overflow-hidden bg-background">
      {bridgeAvailable ? (
        <div
          aria-hidden="true"
          className="app-window-frame pointer-events-none absolute inset-0 z-50"
        />
      ) : null}

      <AppHeader />

      <div className="flex-1 overflow-hidden">
        <ErrorBoundary resetKey={location.pathname}>
          <AppContent
            currentView={currentView}
            selectedToolId={selectedToolId}
          />
        </ErrorBoundary>
      </div>

      <AppFooter />

      <OtaUpdateDialog
        status={resourceUpdateStatus}
        onApplyUpdate={() => void applyResourceUpdate()}
      />
      <StartupBridgeSetupDialog ready={settingsReady} />
    </main>
  );
}
