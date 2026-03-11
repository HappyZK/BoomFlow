import { useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { ErrorBoundary } from "@/components/error-boundary";
import { boomskillApi } from "@/features/boomskill/api/boomskill-api";
import { STARTUP_DIAGNOSE_DELAY_MS } from "@/features/boomskill/constants";
import { useBmpPreview } from "@/features/boomskill/hooks/use-bmp-preview";
import { AppFooter } from "@/features/boomskill/layout/app-footer";
import { AppHeader } from "@/features/boomskill/layout/app-header";
import {
  HOME_ROUTE_PATH,
  resolveAppRouteState
} from "@/features/boomskill/router";
import { useAppStore } from "@/features/boomskill/store";
import { resolveError } from "@/features/boomskill/utils";
import { AppContent } from "@/features/boomskill/views/app-content";

/**
 * Bridge status 轮询间隔 (ms)
 */
const BRIDGE_STATUS_REFRESH_MS = 10_000;

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();

  // 从 store 读取
  const bridgeAvailable = useAppStore((s) => s.bridgeAvailable);
  const silk = useAppStore((s) => s.silk);

  // store actions (引用稳定，无需依赖数组)
  const {
    loadSettings,
    loadWindowState,
    loadResourceUpdateStatus,
    loadSystemFontFamilies,
    refreshBridgeStatus,
    autoDetectAllegro,
    appendLog
  } = useAppStore.getState();

  // BMP 预览仍然由 hook 驱动，将结果同步写入 store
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

  // 路由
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

  // 启动引导 + 事件订阅
  const startupDiagnoseTimerRef = useRef<number | null>(null);
  const bridgePollingRef = useRef<number | null>(null);

  useEffect(() => {
    // 订阅日志事件
    let disposeLog: (() => void) | null = null;
    let disposeResourceUpdate: (() => void) | null = null;
    if (bridgeAvailable) {
      const api = boomskillApi;
      disposeLog = api.onLog((line: unknown) => {
        useAppStore.getState().appendLog(String(line));
      });
      disposeResourceUpdate = api.onResourceUpdateStatus((status: unknown) => {
        useAppStore.getState().setResourceUpdateStatus(status as import("@/features/boomskill/types").ResourceUpdateStatus);
      });
    }

    async function bootstrap(): Promise<void> {
      try {
        const settings = await loadSettings();
        await loadWindowState();
        await loadResourceUpdateStatus();
        await loadSystemFontFamilies();
        await refreshBridgeStatus({ silent: true });
        if (!bridgeAvailable) {
          appendLog("[info] Running in browser preview mode without Electron bridge.");
          return;
        }
        if (!String(settings.allegroExe || "").trim()) {
          await autoDetectAllegro({ silent: false, persist: true, preferredPath: "" });
        }
      } catch (error) {
        const resolved = resolveError(error, "BOOTSTRAP_ERROR");
        useAppStore.getState().appendLog(`[error][${resolved.code}] ${resolved.message}`);
      }
    }

    void bootstrap();

    if (bridgeAvailable) {
      // 延迟诊断
      startupDiagnoseTimerRef.current = window.setTimeout(async () => {
        const store = useAppStore.getState();
        try {
          await store.saveSettings();
          await boomskillApi.diagnose();
        } catch { /* background diagnose - ignore */ }
      }, STARTUP_DIAGNOSE_DELAY_MS);

      // 桥接状态轮询
      bridgePollingRef.current = window.setInterval(() => {
        useAppStore.getState().refreshBridgeStatus({ silent: true });
      }, BRIDGE_STATUS_REFRESH_MS);
    }

    return () => {
      if (startupDiagnoseTimerRef.current !== null) {
        window.clearTimeout(startupDiagnoseTimerRef.current);
        startupDiagnoseTimerRef.current = null;
      }
      if (bridgePollingRef.current !== null) {
        window.clearInterval(bridgePollingRef.current);
        bridgePollingRef.current = null;
      }
      revokePreviewUrl();
      if (disposeLog) disposeLog();
      if (disposeResourceUpdate) disposeResourceUpdate();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Navigation ──

  function goHome(): void {
    navigate(HOME_ROUTE_PATH);
  }

  return (
    <main className="flex h-screen flex-col overflow-hidden">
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
    </main>
  );
}
