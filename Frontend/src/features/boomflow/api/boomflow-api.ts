import { allegroApi } from "@/features/boomflow/api/allegro-api";
import { captureApi } from "@/features/boomflow/api/capture-api";
import { coreApi } from "@/features/boomflow/api/core-api";
import { customSkillApi } from "@/features/boomflow/api/custom-skill-api";
import { footprintHubApi } from "@/features/boomflow/api/footprint-hub-api";
import { ibomApi } from "@/features/boomflow/api/ibom-api";
import { lcscApi } from "@/features/boomflow/api/lcsc-api";
import { silkApi } from "@/features/boomflow/api/silk-api";

export {
  isApiUnavailableError,
  isNativeBridgeAvailable
} from "@/features/boomflow/api/transport";
export {
  allegroApi,
  captureApi,
  coreApi,
  customSkillApi,
  footprintHubApi,
  ibomApi,
  lcscApi,
  silkApi
};

export const boomflowApi = {
  ...coreApi,
  ...captureApi,
  ...silkApi,
  ...allegroApi,
  ...lcscApi,
  ...customSkillApi,
  ...footprintHubApi,
  ...ibomApi
};

export type BoomFlowApi = typeof boomflowApi;
