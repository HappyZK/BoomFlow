import { useState, useCallback } from "react";
import { toast } from "sonner";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import type { ExternalComponentSearchResult } from "@/features/boomflow/types";

interface SearchFlowProps {
  onBack: () => void;
}

export function SearchFlow({ onBack }: SearchFlowProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ExternalComponentSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);

  const handleSearch = useCallback(async () => {
    const trimmed = query.trim();
    if (!trimmed) {
      toast.warning("Please enter a part number to search.");
      return;
    }

    setLoading(true);
    setError(null);
    setResults([]);
    setSearched(true);

    try {
      const response = await boomflowApi.searchExternal({
        query: trimmed,
        sources: ["ultralibrarian", "snapeda", "szlcsc", "componentsearchengine"],
        limit: 10,
      });
      setResults(response.results ?? []);
    } catch (err: unknown) {
      const meta = (err as { meta?: { code?: string; message?: string } })?.meta;
      setError(meta?.message ?? (err instanceof Error ? err.message : "Search failed."));
    } finally {
      setLoading(false);
    }
  }, [query]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && !loading) {
        handleSearch();
      }
    },
    [handleSearch, loading]
  );

  const handleUsePart = useCallback((_result: ExternalComponentSearchResult) => {
    toast.info(
      "CAD model download coming soon - use the detail link to get specifications, then try Manual mode."
    );
  }, []);

  return (
    <div className="space-y-4">
      {/* Header with back button */}
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <IconPlaceholder
            lucide="ChevronLeft"
            hugeicons="ArrowLeft01Icon"
            remixicon="RiArrowLeftSLine"
          />
          Back
        </Button>
        <p className="text-sm text-muted-foreground">
          Search for components by part number (MPN)
        </p>
      </div>

      {/* Search bar */}
      <div className="flex gap-2">
        <Input
          placeholder="Enter part number, e.g. STM32F103C8T6"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={loading}
          className="flex-1"
        />
        <Button onClick={handleSearch} disabled={loading || !query.trim()}>
          {loading ? (
            <IconPlaceholder
              lucide="Loader2"
              hugeicons="Loading01Icon"
              remixicon="RiLoader4Line"
              className="animate-spin"
            />
          ) : (
            <IconPlaceholder
              lucide="Search"
              hugeicons="Search01Icon"
              remixicon="RiSearchLine"
            />
          )}
          {loading ? "Searching..." : "Search"}
        </Button>
      </div>

      {/* Error state */}
      {error && (
        <Card className="border-destructive/50 bg-destructive/5">
          <CardContent className="p-4">
            <p className="text-sm text-destructive">{error}</p>
          </CardContent>
        </Card>
      )}

      {/* Empty state */}
      {searched && !loading && !error && results.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 p-8 text-center">
            <IconPlaceholder
              lucide="SearchX"
              hugeicons="Search01Icon"
              remixicon="RiSearchLine"
              className="size-8 text-muted-foreground"
            />
            <p className="text-sm text-muted-foreground">
              No results found for &quot;{query.trim()}&quot;. Try a different part number.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Results list */}
      {results.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            {results.length} result{results.length !== 1 ? "s" : ""} found
          </p>
          {results.map((result, index) => (
            <ResultCard
              key={`${result.source}-${result.mpn}-${index}`}
              result={result}
              onUse={handleUsePart}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Source badge ── */

function SourceBadge({ source }: { source: string }) {
  const config: Record<string, { label: string; colors: string }> = {
    ultralibrarian: {
      label: "Ultra Librarian",
      colors: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
    },
    snapeda: {
      label: "SnapEDA",
      colors: "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300",
    },
    szlcsc: {
      label: "LCSC",
      colors: "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300",
    },
    componentsearchengine: {
      label: "SamacSys",
      colors: "bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300",
    },
  };

  const { label, colors } = config[source] ?? {
    label: source,
    colors: "bg-gray-100 text-gray-700 dark:bg-gray-900/40 dark:text-gray-300",
  };

  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium leading-none ${colors}`}
    >
      {label}
    </span>
  );
}

/* ── Model availability indicator ── */

function ModelIndicator({ available, label }: { available: boolean; label: string }) {
  return (
    <span
      className={`flex items-center gap-1 text-xs ${
        available ? "text-foreground" : "text-muted-foreground/40"
      }`}
    >
      <span
        className={`inline-block size-1.5 rounded-full ${
          available ? "bg-green-500" : "bg-muted-foreground/30"
        }`}
      />
      {label}
    </span>
  );
}

/* ── Result card ── */

function ResultCard({
  result,
  onUse,
}: {
  result: ExternalComponentSearchResult;
  onUse: (result: ExternalComponentSearchResult) => void;
}) {
  return (
    <Card className="transition-colors hover:border-primary/30">
      <CardContent className="flex items-start gap-4 p-4">
        <div className="min-w-0 flex-1 space-y-1">
          {/* MPN + source badge */}
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold">{result.mpn}</span>
            <SourceBadge source={result.source} />
          </div>

          {/* Manufacturer */}
          {result.manufacturer && (
            <p className="text-xs text-muted-foreground">
              by {result.manufacturer}
            </p>
          )}

          {/* Description */}
          {result.description && (
            <p className="text-xs text-muted-foreground line-clamp-2">
              {result.description}
            </p>
          )}

          {/* Model availability indicators */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
            <ModelIndicator available={result.hasSymbol} label="Symbol" />
            <ModelIndicator available={result.hasFootprint} label="Footprint" />
            <ModelIndicator available={result.has3dModel} label="3D" />
          </div>

          {/* Links */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs">
            {result.detailUrl && (
              <a
                href={result.detailUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-primary hover:underline"
                onClick={(e) => e.stopPropagation()}
              >
                <IconPlaceholder
                  lucide="ExternalLink"
                  hugeicons="Link01Icon"
                  remixicon="RiExternalLinkLine"
                  className="size-3"
                />
                View Details
              </a>
            )}
            {result.datasheetUrl && (
              <a
                href={result.datasheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-primary hover:underline"
                onClick={(e) => e.stopPropagation()}
              >
                <IconPlaceholder
                  lucide="FileText"
                  hugeicons="File02Icon"
                  remixicon="RiFileTextLine"
                  className="size-3"
                />
                Datasheet
              </a>
            )}
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          onClick={() => onUse(result)}
        >
          <IconPlaceholder
            lucide="Download"
            hugeicons="Download01Icon"
            remixicon="RiDownloadLine"
          />
          Use This Part
        </Button>
      </CardContent>
    </Card>
  );
}
