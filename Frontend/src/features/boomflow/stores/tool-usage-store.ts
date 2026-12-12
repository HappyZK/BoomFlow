import { create } from "zustand";

const USED_TOOLS_STORAGE_KEY = "boomflow-used-tools-v1";

function loadUsedToolIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(USED_TOOLS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((v): v is string => typeof v === "string" && v.length > 0)
    );
  } catch {
    return new Set();
  }
}

function persistUsedToolIds(ids: ReadonlySet<string>): void {
  if (typeof window === "undefined") return;
  try {
    if (ids.size === 0) {
      window.localStorage.removeItem(USED_TOOLS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        USED_TOOLS_STORAGE_KEY,
        JSON.stringify(Array.from(ids))
      );
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

interface ToolUsageState {
  usedToolIds: ReadonlySet<string>;
  markToolUsed: (toolId: string) => void;
}

export const useToolUsageStore = create<ToolUsageState>((set, get) => ({
  usedToolIds: loadUsedToolIds(),

  markToolUsed: (toolId) => {
    const normalized = String(toolId || "").trim();
    if (!normalized) {
      return;
    }
    const current = get().usedToolIds;
    if (current.has(normalized)) {
      return;
    }
    const next = new Set(current);
    next.add(normalized);
    persistUsedToolIds(next);
    set({ usedToolIds: next });
  }
}));
