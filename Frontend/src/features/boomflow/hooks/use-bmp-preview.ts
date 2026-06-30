import { useCallback, useEffect, useRef, useState } from "react";

import type { SilkState } from "@/features/boomflow/types";
import {
  buildMonochromeBmpFromText,
  prepareCanvasFontForText,
  resolveError,
  toFileUrl
} from "@/features/boomflow/utils";

export function useBmpPreview(silk: SilkState) {
  const [bmpPreviewSrc, setBmpPreviewSrc] = useState("");
  const [bmpPreviewHint, setBmpPreviewHint] = useState("Preview from text-generated BMP.");
  const [bmpPreviewError, setBmpPreviewError] = useState("");
  const objectUrlRef = useRef("");

  const revokeObjectUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = "";
    }
  }, []);

  useEffect(() => {
    let disposed = false;

    const updatePreview = async () => {
      let nextSrc = "";
      let nextHint = "Preview from text-generated BMP.";
      let nextError = "";

      if (silk.mode === "text") {
        const text = String(silk.text || "").trim();
        if (!text) {
          revokeObjectUrl();
          nextHint = "Enter text to generate BMP preview.";
        } else {
          try {
            const renderInput = {
              text: silk.text,
              font: silk.font,
              style: silk.style,
              sizeMm: silk.picSizeMm,
              mirror: silk.mirror
            };
            await prepareCanvasFontForText(renderInput);
            if (disposed) {
              return;
            }
            const bytes = buildMonochromeBmpFromText(renderInput);
            revokeObjectUrl();
            objectUrlRef.current = URL.createObjectURL(
              new Blob([new Uint8Array(bytes)], { type: "image/bmp" })
            );
            nextSrc = objectUrlRef.current;
            nextHint = "Preview from text-generated BMP.";
          } catch (error) {
            const resolved = resolveError(error, "BMP_PREVIEW_ERROR");
            revokeObjectUrl();
            nextHint = "Text preview is unavailable.";
            nextError = resolved.message;
          }
        }
      } else {
        revokeObjectUrl();
        const bmpPath = String(silk.bmpPath || "").trim();
        if (!bmpPath) {
          nextHint = "Choose a BMP file to preview.";
        } else {
          nextSrc = toFileUrl(bmpPath);
          nextHint = "Preview from selected BMP file.";
        }
      }

      if (!disposed) {
        setBmpPreviewSrc(nextSrc);
        setBmpPreviewHint(nextHint);
        setBmpPreviewError(nextError);
      }
    };

    void updatePreview();

    return () => {
      disposed = true;
    };
  }, [silk, revokeObjectUrl]);

  return {
    bmpPreviewSrc,
    bmpPreviewHint,
    bmpPreviewError,
    setBmpPreviewError,
    revokeObjectUrl
  };
}
