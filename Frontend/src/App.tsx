import { useEffect, useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { ErrorBoundary } from "@/components/error-boundary";
import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { OtaUpdateDialog } from "@/features/boomflow/components/ota-update-dialog";
import { useBmpPreview } from "@/features/boomflow/hooks/use-bmp-preview";
import { AppFooter } from "@/features/boomflow/layout/app-footer";
import { AppHeader } from "@/features/boomflow/layout/app-header";
import {
  HOME_ROUTE_PATH,
  resolveAppRouteState
} from "@/features/boomflow/router";
import { useAppStore } from "@/features/boomflow/store";
import { resolveError } from "@/features/boomflow/utils";
import { AppContent } from "@/features/boomflow/views/app-content";

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();

  const bridgeAvailable = useAppStore((s) => s.bridgeAvailable);
  const silk = useAppStore((s) => s.silk);
  const resourceUpdateStatus = useAppStore((s) => s.resourceUpdateStatus);

  const {
    loadSettings,
    loadWindowState,
    appendLog,
    applyResourceUpdate
  } = useAppStore.getState();

  const {
    bmpPreviewSrc,
    bmpPreviewHint,
    bmpPreviewError,
    revokeObjectUrl: revokePreviewUrl
  } = useBmpPreview(silk);

  useEffect(() => {
    const { setBmpPreviewSrc, setBmpPreviewHint, setBmpPreviewError } = useAppStore.getState();
    setBmpPreviewSrc(bmpPreviewSrc);
    setBmpPreviewHint(bmpPreviewHint);
    setBmpPreviewError(bmpPreviewError);
  }, [bmpPreviewSrc, bmpPreviewHint, bmpPreviewError]);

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
        useAppStore
          .getState()
          .setResourceUpdateStatus(
            status as import("@/features/boomflow/types").ResourceUpdateStatus
          );
      });
    }

    async function bootstrap(): Promise<void> {
      try {
        await loadSettings();
        if (!bridgeAvailable) {
          appendLog("[info] Running in browser preview mode without desktop bridge.");
          return;
        }
        await loadWindowState();
      } catch (error) {
        const resolved = resolveError(error, "BOOTSTRAP_ERROR");
        useAppStore
          .getState()
          .appendLog(`[error][${resolved.code}] ${resolved.message}`);
      }
    }

    void bootstrap();

    return () => {
      revokePreviewUrl();
      if (disposeLog) disposeLog();
      if (disposeResourceUpdate) disposeResourceUpdate();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function goHome(): void {
    navigate(HOME_ROUTE_PATH);
  }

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
            goHome={goHome}
          />
        </ErrorBoundary>
      </div>

      <AppFooter />

      <OtaUpdateDialog
        status={resourceUpdateStatus}
        onApplyUpdate={() => void applyResourceUpdate()}
      />
    </main>
  );
}
