export {};

declare global {
  interface Window {
    boomflowApi?: Record<string, (...args: unknown[]) => unknown>;
    __TAURI__?: unknown;
    __TAURI_IPC__?: unknown;
    __TAURI_INTERNALS__?: unknown;
  }
}
