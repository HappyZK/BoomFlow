import type {
  ComponentSearchParams,
  ComponentSearchResult,
  LibraryCategory,
  LibraryComponent
} from "@/features/boomflow/types";

async function fetchJSON<T>(baseUrl: string, path: string): Promise<T> {
  const url = `${baseUrl.replace(/\/+$/, "")}${path}`;
  const response = await fetch(url);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const message = (body as { error?: { message?: string } })?.error?.message || response.statusText;
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}

export function searchComponents(
  baseUrl: string,
  params: ComponentSearchParams
): Promise<ComponentSearchResult> {
  const query = new URLSearchParams();
  if (params.query) query.set("q", params.query);
  if (params.categoryId) query.set("category_id", String(params.categoryId));
  if (params.manufacturer) query.set("manufacturer", params.manufacturer);
  if (params.status) query.set("status", params.status);
  if (params.page) query.set("page", String(params.page));
  if (params.perPage) query.set("per_page", String(params.perPage));
  return fetchJSON<ComponentSearchResult>(baseUrl, `/api/components?${query.toString()}`);
}

export function getComponent(
  baseUrl: string,
  id: number
): Promise<LibraryComponent> {
  return fetchJSON<LibraryComponent>(baseUrl, `/api/components/${id}`);
}

export function getCategories(
  baseUrl: string
): Promise<{ categories: LibraryCategory[] }> {
  return fetchJSON<{ categories: LibraryCategory[] }>(baseUrl, "/api/categories");
}

export function getFileDownloadUrl(baseUrl: string, fileId: number): string {
  return `${baseUrl.replace(/\/+$/, "")}/api/files/${fileId}/download`;
}
