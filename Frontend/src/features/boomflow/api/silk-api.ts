import { bindApiMethod } from "@/features/boomflow/api/transport";
import type {
  SilkAllegroLayer,
  SilkFontDto,
  SilkLoadBytesRequest,
  SilkLoadFileRequest,
  SilkLogoDto,
  SilkPasteRequest,
  SilkPlaceVectorRequest,
  SilkPlaceVectorResult,
  SilkRebuildImageRequest,
  SilkRenderOutputRequest,
  SilkSelectLogoRequest,
  SilkTextRequest
} from "@/features/boomflow/types";

export const silkApi = {
  silkGetFonts: bindApiMethod<[], SilkFontDto[]>("silkGetFonts", {
    command: "silk_get_fonts",
    useFallback: true,
    fallbackValue: []
  }),
  silkGetLogos: bindApiMethod<[], SilkLogoDto[]>("silkGetLogos", {
    command: "silk_get_logos",
    useFallback: true,
    fallbackValue: []
  }),
  silkBuildText: bindApiMethod<[SilkTextRequest], ArrayBuffer>("silkBuildText", {
    command: "silk_build_text",
    argKey: "payload"
  }),
  silkLoadImageFile: bindApiMethod<[SilkLoadFileRequest], ArrayBuffer>("silkLoadImageFile", {
    command: "silk_load_image_file",
    argKey: "payload"
  }),
  silkLoadImageBytes: bindApiMethod<[SilkLoadBytesRequest], ArrayBuffer>("silkLoadImageBytes", {
    command: "silk_load_image_bytes",
    argKey: "payload"
  }),
  silkPasteClipboardImage: bindApiMethod<[SilkPasteRequest], ArrayBuffer>(
    "silkPasteClipboardImage",
    { command: "silk_paste_clipboard_image", argKey: "payload" }
  ),
  silkSelectLogo: bindApiMethod<[SilkSelectLogoRequest], ArrayBuffer>("silkSelectLogo", {
    command: "silk_select_logo",
    argKey: "payload"
  }),
  silkRebuildImage: bindApiMethod<[SilkRebuildImageRequest], ArrayBuffer>("silkRebuildImage", {
    command: "silk_rebuild_image",
    argKey: "payload"
  }),
  silkRenderOutput: bindApiMethod<[SilkRenderOutputRequest], ArrayBuffer>("silkRenderOutput", {
    command: "silk_render_output",
    argKey: "payload"
  }),
  silkPlaceVector: bindApiMethod<[SilkPlaceVectorRequest], SilkPlaceVectorResult>(
    "silkPlaceVector",
    { command: "silk_place_vector", argKey: "payload" }
  ),
  silkUndoLast: bindApiMethod<[], string>("silkUndoLast", { command: "silk_undo_last" }),
  silkGetAllegroLayers: bindApiMethod<[], SilkAllegroLayer[]>("silkGetAllegroLayers", {
    command: "silk_get_allegro_layers",
    useFallback: true,
    fallbackValue: []
  })
};
