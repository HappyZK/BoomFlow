import { useMemo } from "react";
import type { PinArrangement } from "@/features/boomflow/types";

interface FootprintPreviewProps {
  bodyLengthMm: number;
  bodyWidthMm: number;
  padLengthMm: number;
  padWidthMm: number;
  pitchMm: number;
  padSpacingMm: number;
  pinCount: number;
  pinArrangement: PinArrangement;
  hasExposedPad?: boolean;
  exposedPadLengthMm?: number;
  exposedPadWidthMm?: number;
}

interface PadRect {
  x: number;
  y: number;
  w: number;
  h: number;
  pin: string;
  isPin1: boolean;
}

export function FootprintPreviewSvg({
  bodyLengthMm,
  bodyWidthMm,
  padLengthMm,
  padWidthMm,
  pitchMm,
  padSpacingMm,
  pinCount,
  pinArrangement,
  hasExposedPad = false,
  exposedPadLengthMm = 0,
  exposedPadWidthMm = 0,
}: FootprintPreviewProps) {
  const { pads, viewBox, silkRect } = useMemo(() => {
    const pads: PadRect[] = [];

    if (pinArrangement === "dual") {
      const effectivePitch = pitchMm || padWidthMm * 1.5;
      const halfX = padSpacingMm / 2;
      const leftCount = Math.ceil(pinCount / 2);
      const rightCount = pinCount - leftCount;
      const leftTotalHeight = leftCount > 1 ? (leftCount - 1) * effectivePitch : 0;
      const rightTotalHeight = rightCount > 1 ? (rightCount - 1) * effectivePitch : 0;
      const leftStartY = -leftTotalHeight / 2;
      const rightStartY = -rightTotalHeight / 2;

      // Left side: pins 1..leftCount
      for (let i = 0; i < leftCount; i++) {
        pads.push({
          x: -halfX - padLengthMm / 2,
          y: leftStartY + i * effectivePitch - padWidthMm / 2,
          w: padLengthMm,
          h: padWidthMm,
          pin: String(i + 1),
          isPin1: i === 0,
        });
      }
      // Right side: pins leftCount+1..pinCount, bottom-to-top for CCW numbering
      for (let i = 0; i < rightCount; i++) {
        pads.push({
          x: halfX - padLengthMm / 2,
          y: rightStartY + (rightCount - 1 - i) * effectivePitch - padWidthMm / 2,
          w: padLengthMm,
          h: padWidthMm,
          pin: String(leftCount + i + 1),
          isPin1: false,
        });
      }
    } else if (pinArrangement === "quad") {
      const perSide = Math.floor(pinCount / 4);
      const halfSpacing = padSpacingMm / 2;
      const effectivePitch = pitchMm || 0.5;
      let pinNum = 1;
      const sides: Array<{ axis: "x" | "y"; dir: number; cross: number }> = [
        { axis: "x", dir: 1, cross: halfSpacing },   // bottom
        { axis: "y", dir: -1, cross: halfSpacing },   // right
        { axis: "x", dir: -1, cross: -halfSpacing },  // top
        { axis: "y", dir: 1, cross: -halfSpacing },   // left
      ];

      sides.forEach(({ axis, dir, cross }, sideIdx) => {
        const count = sideIdx === 3 ? pinCount - 3 * perSide : perSide;
        const totalLen = (count - 1) * effectivePitch;
        const start = -totalLen / 2;

        for (let i = 0; i < count; i++) {
          const pos = start + i * effectivePitch;
          if (axis === "x") {
            pads.push({
              x: pos * dir - padWidthMm / 2,
              y: cross - padLengthMm / 2,
              w: padWidthMm,
              h: padLengthMm,
              pin: String(pinNum),
              isPin1: pinNum === 1,
            });
          } else {
            pads.push({
              x: cross - padLengthMm / 2,
              y: pos * dir - padWidthMm / 2,
              w: padLengthMm,
              h: padWidthMm,
              pin: String(pinNum),
              isPin1: pinNum === 1,
            });
          }
          pinNum++;
        }
      });
    } else if (pinArrangement === "grid") {
      const gridSize = Math.ceil(Math.sqrt(pinCount));
      const effectivePitch = pitchMm || 1.0;
      const totalLen = (gridSize - 1) * effectivePitch;
      let count = 0;

      for (let row = 0; row < gridSize && count < pinCount; row++) {
        for (let col = 0; col < gridSize && count < pinCount; col++) {
          const rowLetter = String.fromCharCode(65 + row);
          pads.push({
            x: -totalLen / 2 + col * effectivePitch - padWidthMm / 2,
            y: -totalLen / 2 + row * effectivePitch - padWidthMm / 2,
            w: padWidthMm,
            h: padWidthMm,
            pin: `${rowLetter}${col + 1}`,
            isPin1: count === 0,
          });
          count++;
        }
      }
    } else {
      // single row fallback
      const totalWidth = (pinCount - 1) * (pitchMm || padWidthMm * 1.5);
      const startX = -totalWidth / 2;
      for (let i = 0; i < pinCount; i++) {
        pads.push({
          x: startX + i * (pitchMm || padWidthMm * 1.5) - padWidthMm / 2,
          y: -padLengthMm / 2,
          w: padWidthMm,
          h: padLengthMm,
          pin: String(i + 1),
          isPin1: i === 0,
        });
      }
    }

    // Exposed pad
    if (hasExposedPad && exposedPadLengthMm > 0 && exposedPadWidthMm > 0) {
      pads.push({
        x: -exposedPadLengthMm / 2,
        y: -exposedPadWidthMm / 2,
        w: exposedPadLengthMm,
        h: exposedPadWidthMm,
        pin: "EP",
        isPin1: false,
      });
    }

    // Silkscreen outline
    const silkRect = {
      x: -bodyLengthMm / 2,
      y: -bodyWidthMm / 2,
      w: bodyLengthMm,
      h: bodyWidthMm,
    };

    // Calculate viewBox with margin
    let minX = silkRect.x;
    let minY = silkRect.y;
    let maxX = silkRect.x + silkRect.w;
    let maxY = silkRect.y + silkRect.h;

    for (const pad of pads) {
      minX = Math.min(minX, pad.x);
      minY = Math.min(minY, pad.y);
      maxX = Math.max(maxX, pad.x + pad.w);
      maxY = Math.max(maxY, pad.y + pad.h);
    }

    const margin = Math.max(bodyLengthMm, bodyWidthMm, padSpacingMm) * 0.15 + 0.3;
    const vbX = minX - margin;
    const vbY = minY - margin;
    const vbW = maxX - minX + margin * 2;
    const vbH = maxY - minY + margin * 2;

    return {
      pads,
      silkRect,
      viewBox: `${vbX} ${vbY} ${vbW} ${vbH}`,
    };
  }, [
    bodyLengthMm, bodyWidthMm, padLengthMm, padWidthMm,
    pitchMm, padSpacingMm, pinCount, pinArrangement,
    hasExposedPad, exposedPadLengthMm, exposedPadWidthMm,
  ]);

  const strokeWidth = Math.max(bodyLengthMm, bodyWidthMm, padSpacingMm) * 0.012 + 0.02;
  const pin1DotRadius = strokeWidth * 3;

  return (
    <svg
      viewBox={viewBox}
      className="h-full w-full"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Courtyard background */}
      <rect
        x={silkRect.x - 0.3}
        y={silkRect.y - 0.3}
        width={silkRect.w + 0.6}
        height={silkRect.h + 0.6}
        fill="currentColor"
        className="text-muted/30"
        rx={strokeWidth * 2}
      />

      {/* Silkscreen outline */}
      <rect
        x={silkRect.x}
        y={silkRect.y}
        width={silkRect.w}
        height={silkRect.h}
        fill="none"
        stroke="currentColor"
        className="text-yellow-500"
        strokeWidth={strokeWidth}
      />

      {/* Pads */}
      {pads.map((pad) => (
        <rect
          key={pad.pin}
          x={pad.x}
          y={pad.y}
          width={pad.w}
          height={pad.h}
          fill="currentColor"
          className={pad.pin === "EP" ? "text-emerald-500/60" : "text-red-500"}
          rx={strokeWidth}
        />
      ))}

      {/* Pin 1 marker */}
      {pads.length > 0 && pads[0].isPin1 && (
        <circle
          cx={pads[0].x + pads[0].w / 2}
          cy={pads[0].y + pads[0].h / 2}
          r={pin1DotRadius}
          fill="currentColor"
          className="text-white"
        />
      )}
    </svg>
  );
}
