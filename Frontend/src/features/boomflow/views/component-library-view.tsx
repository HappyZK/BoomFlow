import { useCallback, useEffect, useRef, useState } from "react";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";

import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import {
  searchComponents,
  getComponent,
  getCategories
} from "@/features/boomflow/api/component-library-api";
import type {
  LibraryComponent,
  LibraryComponentFile,
  LibraryCategory,
  ComponentSearchResult
} from "@/features/boomflow/types";
import { useAppStore } from "@/features/boomflow/store";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";

const STATUS_STYLES: Record<string, string> = {
  active: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200",
  deprecated: "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200",
  obsolete: "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200"
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

export function ComponentLibraryView() {
  const busy = useAppStore((s) => s.busy);
  const form = useAppStore((s) => s.form);
  const captureBridgeStatus = useAppStore((s) => s.captureBridgeStatus);

  const [serverUrl, setServerUrl] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<ComponentSearchResult | null>(null);
  const [categories, setCategories] = useState<LibraryCategory[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | undefined>();
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [expandedDetail, setExpandedDetail] = useState<LibraryComponent | null>(null);
  const [loading, setLoading] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [downloadingFileId, setDownloadingFileId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isInteractionLocked = busy;
  const bridgeReady = Boolean(captureBridgeStatus?.bridgeReady);
  const bridgeChecked = captureBridgeStatus !== null;

  // Resolve server URL from form settings
  useEffect(() => {
    const url = form?.componentLibraryUrl || "";
    setServerUrl(url);
  }, [form?.componentLibraryUrl]);

  // Load categories when server URL is set
  useEffect(() => {
    if (!serverUrl) return;
    getCategories(serverUrl)
      .then((data) => setCategories(data.categories || []))
      .catch(() => {});
  }, [serverUrl]);

  const doSearch = useCallback(
    async (searchQuery: string, searchPage: number, categoryId?: number) => {
      if (!serverUrl) return;
      setLoading(true);
      setError("");
      try {
        const data = await searchComponents(serverUrl, {
          query: searchQuery || undefined,
          categoryId,
          page: searchPage,
          perPage: 20
        });
        setResult(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Search failed");
        setResult(null);
      } finally {
        setLoading(false);
      }
    },
    [serverUrl]
  );

  // Initial load and search on query/page/category change
  useEffect(() => {
    if (!serverUrl) return;
    clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      void doSearch(query, page, selectedCategoryId);
    }, query ? 300 : 0);
    return () => clearTimeout(searchTimerRef.current);
  }, [query, page, selectedCategoryId, serverUrl, doSearch]);

  const handleExpandRow = useCallback(
    async (comp: LibraryComponent) => {
      if (expandedId === comp.id) {
        setExpandedId(null);
        setExpandedDetail(null);
        return;
      }
      setExpandedId(comp.id);
      try {
        const detail = await getComponent(serverUrl, comp.id);
        setExpandedDetail(detail);
      } catch {
        setExpandedDetail(null);
      }
    },
    [expandedId, serverUrl]
  );

  const handlePlace = useCallback(
    async (comp: LibraryComponent, file: LibraryComponentFile) => {
      if (!bridgeReady || !serverUrl) return;
      setPlacing(true);
      setError("");
      setSuccess("");
      try {
        await boomflowApi.placeComponent({
          componentId: comp.id,
          fileId: file.id,
          partNumber: comp.partNumber,
          serverUrl
        });
        setSuccess(`${comp.partNumber} placed successfully.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Place failed");
      } finally {
        setPlacing(false);
      }
    },
    [bridgeReady, serverUrl]
  );

  const handleDownload = useCallback(
    async (comp: LibraryComponent, file: LibraryComponentFile) => {
      if (!serverUrl) return;
      setDownloadingFileId(file.id);
      setError("");
      setSuccess("");
      try {
        const result = await boomflowApi.downloadComponentFile({
          componentId: comp.id,
          fileId: file.id,
          partNumber: comp.partNumber,
          serverUrl
        });
        setSuccess(`${file.originalName} cached at ${result.localPath}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Download failed");
      } finally {
        setDownloadingFileId(null);
      }
    },
    [serverUrl]
  );

  const items = result?.items || [];
  const totalPages = result ? Math.ceil(result.total / (result.perPage || 20)) : 0;

  if (!serverUrl) {
    return (
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>Component Library</CardTitle>
            <CardDescription>
              Please configure the component library server URL in Settings first.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Component Library</CardTitle>
          <CardDescription>
            Search and place components from the shared library.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          {success ? (
            <Alert>
              <AlertDescription>{success}</AlertDescription>
            </Alert>
          ) : null}

          {/* Search bar */}
          <div className="flex gap-2">
            <Input
              value={query}
              onChange={(e) => { setQuery(e.target.value); setPage(1); }}
              placeholder="Search by part number, description, manufacturer..."
              className="flex-1"
            />
            {categories.length > 0 ? (
              <select
                className="rounded-md border px-3 py-2 text-sm bg-background"
                value={selectedCategoryId ?? ""}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedCategoryId(val ? Number(val) : undefined);
                  setPage(1);
                }}
              >
                <option value="">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>{cat.name}</option>
                ))}
              </select>
            ) : null}
          </div>

          {bridgeChecked && !bridgeReady ? (
            <Alert>
              <AlertDescription>
                Capture bridge is not connected. Search works but "Place" requires an active bridge.
              </AlertDescription>
            </Alert>
          ) : null}

          {/* Results table */}
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/40">
                <tr>
                  <th className="px-3 py-2">Part Number</th>
                  <th className="px-3 py-2">Description</th>
                  <th className="px-3 py-2">Manufacturer</th>
                  <th className="px-3 py-2">Package</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Files</th>
                </tr>
              </thead>
              <tbody>
                {loading && !items.length ? (
                  <tr>
                    <td className="px-3 py-6 text-muted-foreground text-center" colSpan={6}>
                      Searching...
                    </td>
                  </tr>
                ) : items.length ? (
                  items.map((comp) => (
                    <ComponentRow
                      key={comp.id}
                      comp={comp}
                      expanded={expandedId === comp.id}
                      detail={expandedId === comp.id ? expandedDetail : null}
                      bridgeReady={bridgeReady}
                      placing={placing}
                      locked={isInteractionLocked}
                      downloadingFileId={downloadingFileId}
                      onToggle={() => void handleExpandRow(comp)}
                      onDownload={(file) => void handleDownload(comp, file)}
                      onPlace={(file) => void handlePlace(comp, file)}
                    />
                  ))
                ) : (
                  <tr>
                    <td className="px-3 py-6 text-muted-foreground text-center" colSpan={6}>
                      {serverUrl ? "No components found." : "Configure server URL in Settings."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {totalPages > 1 ? (
            <div className="flex items-center justify-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <span className="text-sm text-muted-foreground">
                Page {page} of {totalPages} ({result?.total || 0} results)
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          ) : result?.total ? (
            <p className="text-center text-sm text-muted-foreground">
              {result.total} result{result.total === 1 ? "" : "s"}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

// ── Row sub-component ──

interface ComponentRowProps {
  comp: LibraryComponent;
  expanded: boolean;
  detail: LibraryComponent | null;
  bridgeReady: boolean;
  placing: boolean;
  locked: boolean;
  downloadingFileId: number | null;
  onToggle: () => void;
  onDownload: (file: LibraryComponentFile) => void;
  onPlace: (file: LibraryComponentFile) => void;
}

function ComponentRow({
  comp,
  expanded,
  detail,
  bridgeReady,
  placing,
  locked,
  downloadingFileId,
  onToggle,
  onDownload,
  onPlace
}: ComponentRowProps) {
  const files = comp.files || [];
  const olbFile = files.find((f) => f.fileType === "olb");

  return (
    <>
      <tr
        className="border-t cursor-pointer hover:bg-muted/30 transition-colors"
        onClick={onToggle}
      >
        <td className="px-3 py-2 font-medium">{comp.partNumber}</td>
        <td className="px-3 py-2 max-w-[200px] truncate">{comp.description || "-"}</td>
        <td className="px-3 py-2">{comp.manufacturer || "-"}</td>
        <td className="px-3 py-2">{comp.packageType || "-"}</td>
        <td className="px-3 py-2">
          <Badge variant="outline" className={STATUS_STYLES[comp.status] || ""}>
            {comp.status}
          </Badge>
        </td>
        <td className="px-3 py-2">{files.length}</td>
      </tr>
      {expanded ? (
        <tr className="border-t bg-muted/10">
          <td colSpan={6} className="px-4 py-3">
            <div className="space-y-3">
              {/* Parameters */}
              {detail?.params && Object.keys(detail.params).length ? (
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-1">Parameters</p>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(detail.params).map(([k, v]) => (
                      <Badge key={k} variant="secondary" className="text-xs">
                        {k}: {v}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Datasheet */}
              {detail?.datasheetUrl ? (
                <div>
                  <a
                    href={detail.datasheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-blue-600 hover:underline"
                  >
                    View Datasheet
                  </a>
                </div>
              ) : null}

              {/* Files */}
              {detail?.files?.length ? (
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-1">CAD Files</p>
                  <div className="space-y-1">
                    {detail.files.map((f) => (
                      <div key={f.id} className="flex items-center gap-2 text-xs">
                        <Badge variant="outline" className="text-[10px]">{f.fileType}</Badge>
                        <span>{f.originalName}</span>
                        <span className="text-muted-foreground">({formatFileSize(f.fileSize)})</span>
                        <button
                          type="button"
                          className="text-blue-600 hover:underline disabled:text-muted-foreground disabled:no-underline"
                          disabled={locked || downloadingFileId === f.id}
                          onClick={(event) => {
                            event.stopPropagation();
                            onDownload(f);
                          }}
                        >
                          {downloadingFileId === f.id ? "Downloading..." : "Download"}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Place button */}
              {olbFile ? (
                <Button
                  size="sm"
                  disabled={!bridgeReady || placing || locked}
                  onClick={(e) => { e.stopPropagation(); onPlace(olbFile); }}
                >
                  <IconPlaceholder lucide="Component" hugeicons="Chip01Icon" remixicon="RiCpuLine" />
                  {placing ? "Placing..." : "Place in Schematic"}
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">No .olb symbol file available for placement.</p>
              )}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}
