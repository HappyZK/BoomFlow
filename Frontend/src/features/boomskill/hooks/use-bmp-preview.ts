import { useCallback, useEffect, useRef, useState } from "react";

import type { SilkState } from "@/features/boomskill/types";
import { buildMonochromeBmpFromText, resolveError, toFileUrl } from "@/features/boomskill/utils";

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

  const updatePreview = useCallback(() => {
    setBmpPreviewError("");
    if (silk.mode === "text") {
      const text = String(silk.text || "").trim();
      if (!text) {
        revokeObjectUrl();
        setBmpPreviewSrc("");
        setBmpPreviewHint("Enter text to generate BMP preview.");
        return;
      }
      try {
        const bytes = buildMonochromeBmpFromText({
          text: silk.text,
          font: silk.font,
          style: silk.style,
          sizeMm: silk.picSizeMm
        });
        revokeObjectUrl();
        objectUrlRef.current = URL.createObjectURL(
          new Blob([new Uint8Array(bytes)], { type: "image/bmp" })
        );
        setBmpPreviewSrc(objectUrlRef.current);
        setBmpPreviewHint("Preview from text-generated BMP.");
      } catch (error) {
        const resolved = resolveError(error, "BMP_PREVIEW_ERROR");
        revokeObjectUrl();
        setBmpPreviewSrc("");
        setBmpPreviewHint("Text preview is unavailable.");
        setBmpPreviewError(resolved.message);
      }
      return;
    }

    revokeObjectUrl();
    const bmpPath = String(silk.bmpPath || "").trim();
    if (!bmpPath) {
      setBmpPreviewSrc("");
      setBmpPreviewHint("Choose a BMP file to preview.");
      return;
    }
    setBmpPreviewSrc(toFileUrl(bmpPath));
    setBmpPreviewHint("Preview from selected BMP file.");
  }, [silk, revokeObjectUrl]);

  useEffect(() => {
    updatePreview();
  }, [updatePreview]);

  return {
    bmpPreviewSrc,
    bmpPreviewHint,
    bmpPreviewError,
    setBmpPreviewError,
    revokeObjectUrl
  };
}
