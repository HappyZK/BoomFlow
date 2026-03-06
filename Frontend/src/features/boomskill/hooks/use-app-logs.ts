import { useCallback, useState } from "react";
import { toast } from "sonner";

import { boomskillApi } from "@/features/boomskill/api/boomskill-api";
import type { LogEntry, ResolvedError } from "@/features/boomskill/types";
import { normalizeLogEntry } from "@/features/boomskill/utils";

const MAX_LOG_ENTRIES = 500;

export function useAppLogs() {
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const appendLog = useCallback((entry: unknown) => {
    const normalized = normalizeLogEntry(entry);
    setLogs((previous) => {
      const next = [...previous, normalized];
      return next.length > MAX_LOG_ENTRIES ? next.slice(next.length - MAX_LOG_ENTRIES) : next;
    });
  }, []);

  function clearLogs(): void {
    setLogs([]);
  }

  function handleClearLogs(): void {
    const hadLogs = logs.length > 0;
    clearLogs();
    toast.info(hadLogs ? "Process logs cleared." : "No logs to clear.");
  }

  function logError(error: ResolvedError): void {
    appendLog(`[error][${error.code}] ${error.message}`);
    if (error.detail) {
      appendLog(`[error-detail] ${error.detail}`);
    }
  }

  function subscribeToLogEvents(): () => void {
    return boomskillApi.onLog((line) => appendLog(line));
  }

  return {
    logs,
    appendLog,
    clearLogs,
    handleClearLogs,
    logError,
    subscribeToLogEvents
  };
}
