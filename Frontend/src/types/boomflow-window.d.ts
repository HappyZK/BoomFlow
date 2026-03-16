export {};

declare global {
  interface Window {
    boomflowApi?: Record<string, (...args: unknown[]) => unknown>;
  }
}
