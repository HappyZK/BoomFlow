import { useMemo } from "react";
import type { PinDefinition } from "@/features/boomflow/types";

interface SymbolPreviewProps {
  pins: PinDefinition[];
  partName?: string;
}

export function SymbolPreviewSvg({ pins, partName }: SymbolPreviewProps) {
  const layout = useMemo(() => {
    let leftPins: PinDefinition[] = [];
    let rightPins: PinDefinition[] = [];
    let topPins: PinDefinition[] = [];
    let bottomPins: PinDefinition[] = [];

    // Check if quad package (all 4 sides present) — rearrange by pin number
    const hasFourSides = pins.some(p => p.side === "top") && pins.some(p => p.side === "bottom")
                      && pins.some(p => p.side === "left") && pins.some(p => p.side === "right");

    if (hasFourSides) {
      const sorted = [...pins].sort((a, b) => (parseInt(a.pinNumber, 10) || 0) - (parseInt(b.pinNumber, 10) || 0));
      const total = sorted.length;
      const perSide = Math.floor(total / 4);
      const rem = total - 4 * perSide;
      let idx = 0;
      for (let i = 0; i < perSide + (rem > 0 ? 1 : 0); i++) leftPins.push(sorted[idx++]);
      for (let i = 0; i < perSide + (rem > 1 ? 1 : 0); i++) bottomPins.push(sorted[idx++]);
      for (let i = 0; i < perSide + (rem > 2 ? 1 : 0); i++) rightPins.push(sorted[idx++]);
      for (let i = 0; i < perSide; i++) topPins.push(sorted[idx++]);
    } else {
      leftPins = pins.filter((p) => p.side === "left");
      rightPins = pins.filter((p) => p.side === "right");
      topPins = pins.filter((p) => p.side === "top");
      bottomPins = pins.filter((p) => p.side === "bottom");
    }

    const pinSpacing = 20;
    const stubLength = 30;
    const padding = 10;

    const verticalPinCount = Math.max(leftPins.length, rightPins.length, 1);
    const horizontalPinCount = Math.max(topPins.length, bottomPins.length, 0);

    const bodyHeight = verticalPinCount * pinSpacing + padding * 2;
    const minBodyWidth = horizontalPinCount > 0
      ? horizontalPinCount * pinSpacing + padding * 2
      : 80;
    const bodyWidth = Math.max(minBodyWidth, 80);

    const bodyX = stubLength;
    const bodyY = topPins.length > 0 ? stubLength : 0;

    const totalW = bodyWidth + stubLength * 2;
    const totalH = bodyHeight + (topPins.length > 0 ? stubLength : 0) + (bottomPins.length > 0 ? stubLength : 0);

    type PinLayout = {
      pin: PinDefinition;
      x1: number; y1: number;
      x2: number; y2: number;
      labelX: number; labelY: number;
      numX: number; numY: number;
      anchor: string;
      numAnchor: string;
    };

    const pinLayouts: PinLayout[] = [];

    // Left pins
    leftPins.forEach((pin, i) => {
      const y = bodyY + padding + (i + 0.5) * pinSpacing;
      pinLayouts.push({
        pin,
        x1: 0, y1: y,
        x2: bodyX, y2: y,
        labelX: bodyX + 6, labelY: y,
        numX: -4, numY: y,
        anchor: "start",
        numAnchor: "end",
      });
    });

    // Right pins — bottom to top for counter-clockwise ordering
    rightPins.forEach((pin, i) => {
      const y = bodyY + padding + (rightPins.length - 1 - i + 0.5) * pinSpacing;
      pinLayouts.push({
        pin,
        x1: bodyX + bodyWidth, y1: y,
        x2: bodyX + bodyWidth + stubLength, y2: y,
        labelX: bodyX + bodyWidth - 6, labelY: y,
        numX: bodyX + bodyWidth + stubLength + 4, numY: y,
        anchor: "end",
        numAnchor: "start",
      });
    });

    // Top pins — right to left for counter-clockwise ordering
    topPins.forEach((pin, i) => {
      const x = bodyX + padding + (topPins.length - 1 - i + 0.5) * pinSpacing;
      pinLayouts.push({
        pin,
        x1: x, y1: 0,
        x2: x, y2: bodyY,
        labelX: x, labelY: bodyY + 12,
        numX: x, numY: -4,
        anchor: "middle",
        numAnchor: "middle",
      });
    });

    // Bottom pins
    bottomPins.forEach((pin, i) => {
      const x = bodyX + padding + (i + 0.5) * pinSpacing;
      const bY = bodyY + bodyHeight;
      pinLayouts.push({
        pin,
        x1: x, y1: bY,
        x2: x, y2: bY + stubLength,
        labelX: x, labelY: bY - 6,
        numX: x, numY: bY + stubLength + 12,
        anchor: "middle",
        numAnchor: "middle",
      });
    });

    const margin = 20;
    const viewBox = `${-margin} ${-margin} ${totalW + margin * 2} ${totalH + margin * 2}`;

    return { bodyX, bodyY, bodyWidth, bodyHeight, pinLayouts, viewBox, totalW, totalH };
  }, [pins]);

  const fontSize = Math.max(7, Math.min(10, 120 / (pins.length + 1)));

  return (
    <svg
      viewBox={layout.viewBox}
      className="h-full w-full"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Body rectangle */}
      <rect
        x={layout.bodyX}
        y={layout.bodyY}
        width={layout.bodyWidth}
        height={layout.bodyHeight}
        fill="currentColor"
        className="text-muted/20"
        stroke="currentColor"
        strokeWidth={1.5}
      />

      {/* Part name */}
      {partName && (
        <text
          x={layout.bodyX + layout.bodyWidth / 2}
          y={layout.bodyY + layout.bodyHeight / 2}
          textAnchor="middle"
          dominantBaseline="central"
          fill="currentColor"
          fontSize={fontSize + 2}
          fontWeight="bold"
        >
          {partName}
        </text>
      )}

      {/* Pins */}
      {layout.pinLayouts.map((pl) => (
        <g key={`${pl.pin.pinNumber}-${pl.pin.side}`}>
          {/* Pin stub line */}
          <line
            x1={pl.x1}
            y1={pl.y1}
            x2={pl.x2}
            y2={pl.y2}
            stroke="currentColor"
            strokeWidth={1}
          />
          {/* Pin name (inside body) */}
          <text
            x={pl.labelX}
            y={pl.labelY}
            textAnchor={pl.anchor}
            dominantBaseline="central"
            fill="currentColor"
            fontSize={fontSize}
          >
            {pl.pin.pinName}
          </text>
          {/* Pin number (outside) */}
          <text
            x={pl.numX}
            y={pl.numY}
            textAnchor={pl.numAnchor}
            dominantBaseline="central"
            fill="currentColor"
            className="text-muted-foreground"
            fontSize={fontSize - 1}
          >
            {pl.pin.pinNumber}
          </text>
        </g>
      ))}
    </svg>
  );
}
