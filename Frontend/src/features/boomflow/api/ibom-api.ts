import { bindApiMethod } from "@/features/boomflow/api/transport";
import type {
  IbomContextResult,
  IbomExportBridgedPayload,
  IbomExportFilePayload,
  IbomExportResult,
  IbomLocatePayload,
  IbomLocateResult,
  IbomScanPayload,
  IbomScanResult
} from "@/features/boomflow/types";

export const ibomApi = {
  ibomGetContext: bindApiMethod<[], IbomContextResult>("ibomGetContext", {
    command: "ibom_get_context",
    useFallback: true,
    fallbackValue: {
      allegroDetected: false,
      cadenceVersion: "",
      allegroExe: "",
      bridgeReady: false,
      allegroRunning: false,
      selectedPort: null,
      sessions: [],
      cacheDir: "",
      cachedCount: 0
    }
  }),
  ibomScanDirs: bindApiMethod<[IbomScanPayload], IbomScanResult>("ibomScanDirs", {
    command: "ibom_scan_dirs",
    argKey: "payload"
  }),
  ibomExportBridged: bindApiMethod<[IbomExportBridgedPayload], IbomExportResult>(
    "ibomExportBridged",
    { command: "ibom_export_bridged", argKey: "payload" }
  ),
  ibomExportFile: bindApiMethod<[IbomExportFilePayload], IbomExportResult>("ibomExportFile", {
    command: "ibom_export_file",
    argKey: "payload"
  }),
  ibomLocateInAllegro: bindApiMethod<[IbomLocatePayload], IbomLocateResult>("ibomLocateInAllegro", {
    command: "ibom_locate_in_allegro",
    argKey: "payload"
  }),
  ibomClearCache: bindApiMethod<[], void>("ibomClearCache", { command: "ibom_clear_cache" }),
  ibomRevealInExplorer: bindApiMethod<[{ path: string }], void>("ibomRevealInExplorer", {
    command: "ibom_reveal_in_explorer",
    argKey: "payload"
  })
};
