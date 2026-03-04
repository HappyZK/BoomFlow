import { matchPath } from "react-router-dom";

import type { AppView } from "@/features/boomskill/types";

const DEFAULT_TOOL_ID = "silk";
const TOOL_ROUTE_PATTERN = "/tools/:toolId";

export const HOME_ROUTE_PATH = "/";
export const SETTINGS_ROUTE_PATH = "/settings";

interface AppRouteState {
  currentView: AppView;
  selectedToolId: string;
  isKnownRoute: boolean;
}

function normalizePathname(pathname: string): string {
  if (!pathname) {
    return HOME_ROUTE_PATH;
  }
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

export function resolveAppRouteState(pathname: string): AppRouteState {
  const normalizedPathname = normalizePathname(pathname);

  if (normalizedPathname === HOME_ROUTE_PATH) {
    return {
      currentView: "home",
      selectedToolId: DEFAULT_TOOL_ID,
      isKnownRoute: true
    };
  }

  if (normalizedPathname === SETTINGS_ROUTE_PATH) {
    return {
      currentView: "settings",
      selectedToolId: DEFAULT_TOOL_ID,
      isKnownRoute: true
    };
  }

  const toolMatch = matchPath(
    { path: TOOL_ROUTE_PATTERN, end: true },
    normalizedPathname
  );
  const routeToolId = String(toolMatch?.params?.toolId || "").trim();
  if (toolMatch) {
    return {
      currentView: "tool",
      selectedToolId: routeToolId || DEFAULT_TOOL_ID,
      isKnownRoute: true
    };
  }

  return {
    currentView: "home",
    selectedToolId: DEFAULT_TOOL_ID,
    isKnownRoute: false
  };
}

export function buildToolRoutePath(toolId: string): string {
  const normalizedToolId = String(toolId || "").trim() || DEFAULT_TOOL_ID;
  return `/tools/${encodeURIComponent(normalizedToolId)}`;
}
