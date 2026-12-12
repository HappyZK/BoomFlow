import { bindApiMethod, bindSubscriptionMethod } from "@/features/boomflow/api/transport";
import type {
  BatchActionResult,
  BatchNormalizePayload,
  BridgeCommandResult,
  CompilePsmPayload,
  EditDraPayload,
  EditDraResult,
  FootprintDetailResult,
  FootprintEngineStatus,
  FootprintHubConfig,
  FootprintHubEnvDetect,
  FootprintScanResult,
  IndexBatchPayload,
  IndexBatchResult,
  PadstackSpec,
  ReadPadPayload,
  SavePadPayload,
  SavePadResult
} from "@/features/boomflow/types";

export const footprintHubApi = {
  footprintHubWarmupWorker: bindApiMethod<[FootprintHubConfig], FootprintEngineStatus>(
    "footprintHubWarmupWorker",
    {
      command: "footprint_hub_warmup_worker",
      argKey: "payload",
      useFallback: true,
      fallbackValue: { mode: "on_demand", detail: "" }
    }
  ),
  footprintHubShutdownWorker: bindApiMethod<[], void>("footprintHubShutdownWorker", {
    command: "footprint_hub_shutdown_worker",
    useFallback: true,
    fallbackValue: undefined
  }),
  footprintHubDetectDirs: bindApiMethod<[], FootprintHubEnvDetect>("footprintHubDetectDirs", {
    command: "footprint_hub_detect_dirs",
    useFallback: true,
    fallbackValue: {
      allegroDetected: false,
      cadenceVersion: "",
      cadenceRoot: "",
      allegroExe: "",
      envFilesRead: [],
      draDirs: [],
      psmDirs: [],
      padDirs: [],
      defaultPsmOutputDir: "",
      padCount: 0
    }
  }),
  footprintHubScan: bindApiMethod<[FootprintHubConfig], FootprintScanResult>("footprintHubScan", {
    command: "footprint_hub_scan",
    argKey: "payload"
  }),
  footprintHubClearCache: bindApiMethod<[], void>("footprintHubClearCache", {
    command: "footprint_hub_clear_cache"
  }),
  footprintHubCancelIndex: bindApiMethod<[], void>("footprintHubCancelIndex", {
    command: "footprint_hub_cancel_index"
  }),
  footprintHubIndexBatch: bindApiMethod<[IndexBatchPayload], IndexBatchResult>(
    "footprintHubIndexBatch",
    { command: "footprint_hub_index_batch", argKey: "payload" }
  ),
  footprintHubGetDetail: bindApiMethod<
    [{ config: FootprintHubConfig; id: string; sourcePath?: string; force?: boolean }],
    FootprintDetailResult
  >("footprintHubGetDetail", { command: "footprint_hub_get_detail", argKey: "payload" }),
  footprintHubCompilePsm: bindApiMethod<[CompilePsmPayload], BatchActionResult>(
    "footprintHubCompilePsm",
    { command: "footprint_hub_compile_psm", argKey: "payload" }
  ),
  footprintHubBatchNormalize: bindApiMethod<[BatchNormalizePayload], BatchActionResult>(
    "footprintHubBatchNormalize",
    { command: "footprint_hub_batch_normalize", argKey: "payload" }
  ),
  footprintHubEditDra: bindApiMethod<[EditDraPayload], EditDraResult>("footprintHubEditDra", {
    command: "footprint_hub_edit_dra",
    argKey: "payload"
  }),
  footprintHubReadPad: bindApiMethod<[ReadPadPayload], PadstackSpec>("footprintHubReadPad", {
    command: "footprint_hub_read_pad",
    argKey: "payload"
  }),
  footprintHubSavePad: bindApiMethod<[SavePadPayload], SavePadResult>("footprintHubSavePad", {
    command: "footprint_hub_save_pad",
    argKey: "payload"
  }),
  footprintHubOpenInAllegro: bindApiMethod<[{ path: string }], void>("footprintHubOpenInAllegro", {
    command: "footprint_hub_open_in_allegro",
    argKey: "payload"
  }),
  footprintHubRevealInExplorer: bindApiMethod<[{ path: string }], void>(
    "footprintHubRevealInExplorer",
    { command: "footprint_hub_reveal_in_explorer", argKey: "payload" }
  ),
  footprintHubRefreshInBoard: bindApiMethod<[{ symbolName: string }], BridgeCommandResult>(
    "footprintHubRefreshInBoard",
    { command: "footprint_hub_refresh_in_board", argKey: "payload" }
  ),
  onFootprintHubProgress: bindSubscriptionMethod<unknown>(
    "onFootprintHubProgress",
    "footprint-hub:progress"
  ),
  onFootprintHubEngine: bindSubscriptionMethod<unknown>(
    "onFootprintHubEngine",
    "footprint-hub:engine"
  )
};
