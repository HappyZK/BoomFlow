import { useState, useCallback, useEffect, useRef } from "react";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import type { PackageInfo } from "@/features/boomskill/types";

interface PackageManagerViewProps {
  busy: boolean;
  bridgeAvailable: boolean;
  getInstalledPackages: () => Promise<PackageInfo[]>;
  installPackage: (packageId: string) => Promise<void>;
  uninstallPackage: (packageId: string) => Promise<void>;
  updatePackage: (packageId: string) => Promise<void>;
}

export function PackageManagerView({
  busy,
  bridgeAvailable,
  getInstalledPackages,
  installPackage,
  uninstallPackage,
  updatePackage
}: PackageManagerViewProps) {
  const [packages, setPackages] = useState<PackageInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const loadingRef = useRef(false);

  const isInteractionLocked = busy || !bridgeAvailable;

  const loadPackages = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const packageList = await getInstalledPackages();
      if (!mountedRef.current) return;
      setPackages(packageList);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : "Failed to load packages");
    } finally {
      loadingRef.current = false;
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [getInstalledPackages]);

  // Fetch once on mount, cleanup on unmount
  useEffect(() => {
    mountedRef.current = true;
    if (bridgeAvailable) {
      loadPackages();
    }
    return () => {
      mountedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleInstall = useCallback(async (packageId: string, packageName: string) => {
    setError(null);
    setSuccess(null);
    setLoading(true);

    try {
      await installPackage(packageId);
      if (!mountedRef.current) return;
      setSuccess(`Successfully installed ${packageName}`);
      await loadPackages();
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : "Failed to install package");
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [installPackage, loadPackages]);

  const handleUninstall = useCallback(async (packageId: string, packageName: string) => {
    setError(null);
    setSuccess(null);
    setLoading(true);

    try {
      await uninstallPackage(packageId);
      if (!mountedRef.current) return;
      setSuccess(`Successfully uninstalled ${packageName}`);
      await loadPackages();
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : "Failed to uninstall package");
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [uninstallPackage, loadPackages]);

  const handleUpdate = useCallback(async (packageId: string, packageName: string) => {
    setError(null);
    setSuccess(null);
    setLoading(true);

    try {
      await updatePackage(packageId);
      if (!mountedRef.current) return;
      setSuccess(`Successfully updated ${packageName}`);
      await loadPackages();
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : "Failed to update package");
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [updatePackage, loadPackages]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Package Manager</CardTitle>
          <CardDescription>
            Manage SKILL packages and extensions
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

          <div className="flex justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={loadPackages}
              disabled={isInteractionLocked || loading}
            >
              <IconPlaceholder lucide="RefreshCw" hugeicons="RefreshIcon" remixicon="RiRefreshLine" />
              Refresh
            </Button>
          </div>

          <div className="rounded-lg border">
            <ScrollArea className="h-[500px]">
              {loading && packages.length === 0 ? (
                <div className="flex h-full items-center justify-center p-8 text-muted-foreground">
                  <p>Loading packages...</p>
                </div>
              ) : packages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-muted-foreground">
                  <IconPlaceholder lucide="Package" hugeicons="PackageIcon" remixicon="RiArchiveLine" />
                  <p>No packages found</p>
                  <p className="text-sm">Install packages to extend functionality</p>
                </div>
              ) : (
                <div className="divide-y">
                  {packages.map((pkg) => (
                    <div key={pkg.id} className="p-4 hover:bg-muted/50">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1 space-y-1">
                          <div className="flex items-center gap-2">
                            <h3 className="font-semibold">{pkg.name}</h3>
                            <Badge variant={pkg.installed ? "default" : "outline"}>
                              {pkg.installed ? "Installed" : "Available"}
                            </Badge>
                            {pkg.updateAvailable && (
                              <Badge variant="secondary">
                                Update Available
                              </Badge>
                            )}
                          </div>
                          <p className="text-sm text-muted-foreground">
                            {pkg.description}
                          </p>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span>Version: {pkg.version}</span>
                            {pkg.updateAvailable && pkg.newVersion && (
                              <span>-&gt; {pkg.newVersion}</span>
                            )}
                          </div>
                        </div>

                        <div className="flex gap-2">
                          {pkg.installed ? (
                            <>
                              {pkg.updateAvailable && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleUpdate(pkg.id, pkg.name)}
                                  disabled={isInteractionLocked || loading}
                                >
                                  <IconPlaceholder lucide="RefreshCw" hugeicons="RefreshIcon" remixicon="RiRefreshLine" />
                                  Update
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="destructive"
                                onClick={() => handleUninstall(pkg.id, pkg.name)}
                                disabled={isInteractionLocked || loading}
                              >
                                <IconPlaceholder lucide="Trash2" hugeicons="Delete02Icon" remixicon="RiDeleteBinLine" />
                                Uninstall
                              </Button>
                            </>
                          ) : (
                            <Button
                              size="sm"
                              onClick={() => handleInstall(pkg.id, pkg.name)}
                              disabled={isInteractionLocked || loading}
                            >
                              <IconPlaceholder lucide="Download" hugeicons="Download01Icon" remixicon="RiDownloadLine" />
                              Install
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </ScrollArea>
          </div>

          {!bridgeAvailable && (
            <p className="text-center text-sm text-muted-foreground">
              Bridge not available. Please ensure Allegro is running.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>About Packages</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <ul className="list-inside list-disc space-y-1">
            <li>Packages extend BoomSkill with additional functionality</li>
            <li>Updates are checked automatically when available</li>
            <li>Uninstalling a package removes all its files</li>
            <li>Some packages may require Allegro restart</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
