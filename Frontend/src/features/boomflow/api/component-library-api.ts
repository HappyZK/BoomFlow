import type {
  ComponentSearchParams,
  ComponentSearchResult,
  LibraryCategory,
  LibraryComponent
} from "@/features/boomflow/types";

import { boomflowApi } from "@/features/boomflow/api/boomflow-api";

export function searchComponents(
  baseUrl: string,
  params: ComponentSearchParams
): Promise<ComponentSearchResult> {
  return boomflowApi.searchLibraryComponents({ serverUrl: baseUrl, params });
}

export function getComponent(
  baseUrl: string,
  id: number
): Promise<LibraryComponent> {
  return boomflowApi.getLibraryComponent({ serverUrl: baseUrl, componentId: id });
}

export function getCategories(
  baseUrl: string
): Promise<{ categories: LibraryCategory[] }> {
  return boomflowApi.getComponentCategories({ serverUrl: baseUrl });
}
