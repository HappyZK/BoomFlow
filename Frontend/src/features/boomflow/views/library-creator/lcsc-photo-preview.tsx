import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { cn } from "@/lib/utils";

interface LcscPhotoPreviewProps {
  src: string;
  alt: string;
  className?: string;
}

interface PhotoTransform {
  srcKey: string;
  tx: number;
  ty: number;
  scale: number;
}

const DEFAULT_TRANSFORM = { tx: 0, ty: 0, scale: 1 };

export function LcscPhotoPreview({
  src,
  alt,
  className,
}: LcscPhotoPreviewProps) {
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const [state, setState] = useState<PhotoTransform>(() => ({
    srcKey: src,
    ...DEFAULT_TRANSFORM,
  }));

  const current =
    state.srcKey === src ? state : { srcKey: src, ...DEFAULT_TRANSFORM };
  const latestRef = useRef({
    src,
    tx: current.tx,
    ty: current.ty,
    scale: current.scale,
  });

  useEffect(() => {
    latestRef.current = {
      src,
      tx: current.tx,
      ty: current.ty,
      scale: current.scale,
    };
  }, [src, current.tx, current.ty, current.scale]);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    startTx: number;
    startTy: number;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    startTx: 0,
    startTy: 0,
  });

  useEffect(() => {
    if (!containerEl) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const rect = containerEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const { src: key, tx, ty, scale } = latestRef.current;
      const factor = e.deltaY > 0 ? 1 / 1.15 : 1.15;
      const nextScale = Math.min(12.5, Math.max(0.25, scale * factor));
      const ratio = nextScale / scale;

      const mx = e.clientX - rect.left - rect.width / 2;
      const my = e.clientY - rect.top - rect.height / 2;

      setState({
        srcKey: key,
        tx: mx - (mx - tx) * ratio,
        ty: my - (my - ty) * ratio,
        scale: nextScale,
      });
    };

    containerEl.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      containerEl.removeEventListener("wheel", onWheel);
    };
  }, [containerEl]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startTx: latestRef.current.tx,
        startTy: latestRef.current.ty,
      };
    },
    []
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag.active || drag.pointerId !== e.pointerId) return;
      setState({
        srcKey: latestRef.current.src,
        tx: drag.startTx + (e.clientX - drag.startX),
        ty: drag.startTy + (e.clientY - drag.startY),
        scale: latestRef.current.scale,
      });
    },
    []
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (dragRef.current.pointerId !== e.pointerId) return;
      dragRef.current.active = false;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    },
    []
  );

  const reset = useCallback(() => {
    setState({
      srcKey: latestRef.current.src,
      ...DEFAULT_TRANSFORM,
    });
  }, []);

  const isTransformed =
    Math.abs(current.tx) > 1 ||
    Math.abs(current.ty) > 1 ||
    Math.abs(current.scale - 1) > 0.01;

  return (
    <div
      className={cn(
        "relative flex h-full w-full items-center justify-center overflow-hidden bg-white select-none",
        className
      )}
    >
      {isTransformed && (
        <Button
          type="button"
          variant="outline"
          size="icon-xs"
          onClick={(e) => {
            e.stopPropagation();
            reset();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          title="重置视图"
          className="absolute bottom-1.5 right-1.5 z-10 bg-background/85 text-muted-foreground backdrop-blur hover:bg-background hover:text-foreground"
        >
          <IconPlaceholder
            lucide="RotateCcw"
            hugeicons="ArrowReloadHorizontalIcon"
            remixicon="RiRefreshLine"
            className="size-3.5"
          />
        </Button>
      )}

      <div
        ref={setContainerEl}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={reset}
        className="flex h-full w-full cursor-grab items-center justify-center p-2 active:cursor-grabbing"
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          referrerPolicy="no-referrer"
          style={{
            transform: `translate3d(${current.tx}px, ${current.ty}px, 0) scale(${current.scale})`,
            transformOrigin: "center center",
          }}
          className="pointer-events-none max-h-full max-w-full object-contain will-change-transform"
        />
      </div>
    </div>
  );
}
