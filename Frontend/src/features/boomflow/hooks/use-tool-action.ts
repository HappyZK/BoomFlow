import { useCallback } from "react";

import { useAppStore } from "@/features/boomflow/store";
import type { ActionResult } from "@/features/boomflow/types";
import { resolveError } from "@/features/boomflow/utils";

export function useToolAction() {
  return useCallback(async function runToolAction<T>(
    fn: () => Promise<T>
  ): Promise<ActionResult<T>> {
    const { saveSettings, setBusy, appendLog } = useAppStore.getState();
    setBusy(true);
    try {
      await saveSettings();
      const data = await fn();
      return { ok: true, data };
    } catch (error) {
      const resolved = resolveError(error, "UNHANDLED_ERROR");
      appendLog(`[error][${resolved.code}] ${resolved.message}`);
      if (resolved.detail) appendLog(`[error-detail] ${resolved.detail}`);
      return { ok: false, error: resolved };
    } finally {
      setBusy(false);
    }
  }, []);
}
