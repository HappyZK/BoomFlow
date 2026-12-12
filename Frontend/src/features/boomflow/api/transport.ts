import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { UnlistenFn } from "@tauri-apps/api/event";

import type { ApiError, ApiMeta } from "@/features/boomflow/types";

type ApiMethod = (...args: unknown[]) => unknown;
type NativeApi = Record<string, ApiMethod>;

export type TauriFallback<T> = (...args: unknown[]) => Promise<T>;

export interface CallApiOptions<T> {
  /** Rust `#[tauri::command]` name (when invoked directly via Tauri). */
  command?: string;
  /** Rust parameter wrapper key (e.g. `"payload"`, `"patch"`, `"value"`). Omit for no-arg commands. */
  argKey?: string;
  fallbackValue?: T;
  useFallback?: boolean;
  tauriFallback?: TauriFallback<T>;
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    (isTauri() || "__TAURI__" in window || "__TAURI_IPC__" in window)
  );
}

export function normalizeApiError(error: unknown, fallbackCode: string): ApiError {
  if ((error as ApiError | null | undefined)?.meta?.code) {
    return error as ApiError;
  }

  let meta: ApiMeta | null = null;
  if (error && typeof error === "object") {
    const row = error as Partial<ApiMeta> & { message?: string };
    if (typeof row.code === "string" || typeof row.message === "string") {
      meta = {
        code: row.code ?? fallbackCode,
        message: row.message ?? "Unexpected error",
        detail: row.detail ?? ""
      };
    }
  } else if (typeof error === "string") {
    try {
      const parsed = JSON.parse(error) as Partial<ApiMeta>;
      if (parsed && (typeof parsed.code === "string" || typeof parsed.message === "string")) {
        meta = {
          code: parsed.code ?? fallbackCode,
          message: parsed.message ?? "Unexpected error",
          detail: parsed.detail ?? ""
        };
      }
    } catch {
      meta = {
        code: fallbackCode,
        message: error,
        detail: ""
      };
    }
  }

  if (!meta) {
    meta = {
      code: fallbackCode,
      message: (error as Error | null | undefined)?.message ?? "Unexpected error",
      detail: ""
    };
  }

  const nextError = new Error(meta.message) as ApiError;
  nextError.meta = meta;
  return nextError;
}

function createUnsupportedTauriError(methodName: string): ApiError {
  const nextError = new Error(
    "This capability is not available in the current Tauri version."
  ) as ApiError;
  nextError.meta = {
    code: "TAURI_NOT_IMPLEMENTED",
    message: "This capability is not available in the current Tauri version.",
    detail: `Method: ${methodName}`
  };
  return nextError;
}

function createApiUnavailableError(methodName: string): ApiError {
  const message =
    "BoomFlow native desktop API is unavailable. Run this UI inside the BoomFlow desktop app.";
  const error = new Error(message) as ApiError;
  const meta: ApiMeta = {
    code: "ELECTRON_API_UNAVAILABLE",
    message,
    detail: `Missing API method: ${methodName}`
  };
  error.meta = meta;
  return error;
}

export function getNativeApi(): NativeApi | null {
  if (typeof window === "undefined") {
    return null;
  }
  const api = window.boomflowApi;
  return api && typeof api === "object" ? api : null;
}

export function isNativeBridgeAvailable(): boolean {
  return getNativeApi() !== null || isTauriRuntime();
}

export function isApiUnavailableError(error: unknown): error is ApiError {
  const meta = (error as ApiError | null | undefined)?.meta;
  return meta?.code === "ELECTRON_API_UNAVAILABLE" || meta?.code === "TAURI_NOT_IMPLEMENTED";
}

function callApi<T>(
  methodName: string,
  args: unknown[] = [],
  { command, argKey, fallbackValue, useFallback = false, tauriFallback }: CallApiOptions<T> = {}
): Promise<T> {
  const api = getNativeApi();
  const target = api && typeof api[methodName] === "function" ? api[methodName] : null;
  if (target) {
    try {
      return Promise.resolve(target(...args) as T).catch((error) =>
        Promise.reject(normalizeApiError(error, "NATIVE_API_CALL_FAILED"))
      );
    } catch (error) {
      return Promise.reject(normalizeApiError(error, "NATIVE_API_CALL_FAILED"));
    }
  }

  if (isTauriRuntime()) {
    if (command) {
      const invokePromise = argKey
        ? invoke<T>(command, { [argKey]: args[0] ?? {} })
        : invoke<T>(command);
      return invokePromise.catch((error) =>
        Promise.reject(normalizeApiError(error, "TAURI_COMMAND_FAILED"))
      );
    }
    if (typeof tauriFallback === "function") {
      return tauriFallback(...args).catch((error) =>
        Promise.reject(normalizeApiError(error, "TAURI_API_CALL_FAILED"))
      );
    }
    return Promise.reject(createUnsupportedTauriError(methodName));
  }

  if (useFallback) {
    return Promise.resolve(fallbackValue as T);
  }
  return Promise.reject(createApiUnavailableError(methodName));
}

export function bindApiMethod<Args extends unknown[], Return>(
  methodName: string,
  options: CallApiOptions<Return> = {}
) {
  return (...args: Args): Promise<Return> => callApi<Return>(methodName, args, options);
}

export function bindSubscriptionMethod<T = unknown>(methodName: string, tauriEventName?: string) {
  return (handler: (entry: T) => void): (() => void) => {
    const api = getNativeApi();
    const target = api && typeof api[methodName] === "function" ? api[methodName] : null;
    if (target) {
      try {
        const dispose = target(handler);
        return typeof dispose === "function" ? (dispose as () => void) : () => {};
      } catch {
        return () => {};
      }
    }

    if (tauriEventName && isTauriRuntime()) {
      let unlisten: UnlistenFn | undefined;
      let disposed = false;
      listen<T>(tauriEventName, (event) => handler(event.payload))
        .then((fn) => {
          if (disposed) {
            fn();
          } else {
            unlisten = fn;
          }
        })
        .catch(() => {});
      return () => {
        disposed = true;
        unlisten?.();
      };
    }

    return () => {};
  };
}
