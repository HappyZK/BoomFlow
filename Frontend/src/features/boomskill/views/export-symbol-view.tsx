import { useState, useCallback, useEffect, useRef } from "react";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ScrollArea } from "@/components/ui/scroll-area";

interface ExportSymbolViewProps {
  busy: boolean;
  bridgeAvailable: boolean;
  getSymbolList: () => Promise<string[]>;
  exportSymbols: (symbols: string[], outputDir: string) => Promise<void>;
  pickDirectory: () => Promise<string | null>;
}

export function ExportSymbolView({
  busy,
  bridgeAvailable,
  getSymbolList,
  exportSymbols,
  pickDirectory
}: ExportSymbolViewProps) {
  const [symbols, setSymbols] = useState<string[]>([]);
  const [selectedSymbols, setSelectedSymbols] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const loadingRef = useRef(false);

  const isInteractionLocked = busy || !bridgeAvailable;

  const loadSymbols = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const symbolList = await getSymbolList();
      if (!mountedRef.current) return;
      setSymbols(symbolList);
      if (symbolList.length === 0) {
        setError("No symbols found in the current design");
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : "Failed to load symbols");
    } finally {
      loadingRef.current = false;
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [getSymbolList]);

  // Fetch once on mount, cleanup on unmount
  useEffect(() => {
    mountedRef.current = true;
    if (bridgeAvailable) {
      loadSymbols();
    }
    return () => {
      mountedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleSymbol = useCallback((symbol: string, checked: boolean) => {
    setSelectedSymbols((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(symbol);
      } else {
        next.delete(symbol);
      }
      return next;
    });
  }, []);

  const handleSelectAll = useCallback(() => {
    setSelectedSymbols(new Set(symbols));
  }, [symbols]);

  const handleDeselectAll = useCallback(() => {
    setSelectedSymbols(new Set());
  }, []);

  const handleExport = useCallback(async () => {
    if (selectedSymbols.size === 0) {
      setError("Please select at least one symbol to export");
      return;
    }

    const outputDir = await pickDirectory();
    if (!outputDir) {
      return;
    }

    setError(null);
    setSuccess(null);
    setLoading(true);

    try {
      await exportSymbols(Array.from(selectedSymbols), outputDir);
      if (!mountedRef.current) return;
      setSuccess(`Successfully exported ${selectedSymbols.size} symbol(s) to ${outputDir}`);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : "Failed to export symbols");
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [selectedSymbols, pickDirectory, exportSymbols]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Symbol List</CardTitle>
          <CardDescription>
            Select symbols to export from the current design
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {success && (
            <Alert>
              <AlertDescription>{success}</AlertDescription>
            </Alert>
          )}

          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleSelectAll}
              disabled={isInteractionLocked || symbols.length === 0}
            >
              Select All
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleDeselectAll}
              disabled={isInteractionLocked || selectedSymbols.size === 0}
            >
              Deselect All
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={loadSymbols}
              disabled={isInteractionLocked}
            >
              Refresh
            </Button>
          </div>

          <div className="rounded-lg border">
            <ScrollArea className="h-[400px]">
              {loading ? (
                <div className="flex h-full items-center justify-center p-8 text-muted-foreground">
                  <p>Loading symbols...</p>
                </div>
              ) : symbols.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-muted-foreground">
                  <IconPlaceholder lucide="Package" hugeicons="PackageIcon" remixicon="RiArchiveLine" />
                  <p>No symbols found</p>
                  <p className="text-sm">Open a design with symbols to export</p>
                </div>
              ) : (
                <div className="space-y-1 p-4">
                  {symbols.map((symbol) => (
                    <div
                      key={symbol}
                      className="flex items-center space-x-2 rounded-md p-2 hover:bg-muted"
                    >
                      <Checkbox
                        id={`symbol-${symbol}`}
                        checked={selectedSymbols.has(symbol)}
                        onCheckedChange={(checked) =>
                          handleToggleSymbol(symbol, checked === true)
                        }
                        disabled={isInteractionLocked}
                      />
                      <label
                        htmlFor={`symbol-${symbol}`}
                        className="flex-1 cursor-pointer text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                      >
                        {symbol}
                      </label>
                    </div>
                  ))}
                </div>
              )}
            </ScrollArea>
          </div>

          <div className="flex items-center justify-between rounded-lg bg-muted p-3">
            <span className="text-sm font-medium">
              Selected: {selectedSymbols.size} / {symbols.length}
            </span>
            <Button
              onClick={handleExport}
              disabled={isInteractionLocked || selectedSymbols.size === 0 || loading}
            >
              <IconPlaceholder lucide="Download" hugeicons="Download01Icon" remixicon="RiDownloadLine" />
              Export Selected
            </Button>
          </div>

          {!bridgeAvailable && (
            <p className="text-center text-sm text-muted-foreground">
              Bridge not available. Please ensure Allegro is running.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
