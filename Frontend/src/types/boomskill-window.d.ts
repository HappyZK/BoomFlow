export {};

declare global {
  interface Window {
    boomskillApi?: Record<string, (...args: unknown[]) => unknown>;
  }
}
