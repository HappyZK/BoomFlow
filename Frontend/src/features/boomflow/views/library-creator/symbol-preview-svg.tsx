import { useMemo } from "react";
import type { PinDefinition } from "@/features/boomflow/types";

interface SymbolPreviewProps {
  pins: PinDefinition[];
  partName?: string;
}

type SvgTextAnchor = "start" | "middle" | "end" | "inherit";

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

    // Layout constants
    const pinSpacing = 24;
    const stubLen = 20;
    const charW = 7;      // approx char width for sizing
    // Compute body dimensions based on pin name lengths
    const maxLeftName = leftPins.reduce((m, p) => Math.max(m, p.pinName.length), 0);
    const maxRightName = rightPins.reduce((m, p) => Math.max(m, p.pinName.length), 0);
    const maxTopName = topPins.reduce((m, p) => Math.max(m, p.pinName.length), 0);
    const maxBottomName = bottomPins.reduce((m, p) => Math.max(m, p.pinName.length), 0);

    const vertCount = Math.max(leftPins.length, rightPins.length, 1);
    const horizCount = Math.max(topPins.length, bottomPins.length, 0);

    // Width: fit left+right pin names + gap
    let nameW = 40;
    if (leftPins.length > 0 && rightPins.length > 0) {
      nameW = (maxLeftName + maxRightName + 4) * charW;
    } else if (leftPins.length > 0 || rightPins.length > 0) {
      nameW = (Math.max(maxLeftName, maxRightName) + 2) * charW;
    }
    const horizW = (horizCount + 1) * pinSpacing;
    let bodyW = Math.max(nameW, horizW, 60);

    // Height: fit vertical pins + clearance for top/bottom rotated names
    const vertH = (vertCount + 1) * pinSpacing;
    const rotatedNameH = Math.max(maxTopName, maxBottomName, 0) * charW;
    let bodyH = Math.max(vertH, 40);
    if (hasFourSides) {
      bodyH = Math.max(bodyH, vertH + rotatedNameH);
      const maxDim = Math.max(bodyW, bodyH);
      bodyW = maxDim;
      bodyH = maxDim;
    }

    // Round up to pin spacing grid
    bodyW = Math.ceil(bodyW / pinSpacing) * pinSpacing;
    bodyH = Math.ceil(bodyH / pinSpacing) * pinSpacing;

    // Body origin
    const hasTop = topPins.length > 0;
    const hasBottom = bottomPins.length > 0;
    const bodyX = stubLen + 16; // room for pin number text
    const bodyY = hasTop ? stubLen + 16 : 8;

    // Total canvas
    const totalW = bodyX + bodyW + stubLen + 20;
    const totalH = bodyY + bodyH + (hasBottom ? stubLen + 16 : 8);

    // Pin positions
    type PL = {
      pin: PinDefinition;
      stubX1: number; stubY1: number; stubX2: number; stubY2: number;
      dotX: number; dotY: number;
      nameX: number; nameY: number; nameAnchor: SvgTextAnchor; nameRotate?: number;
      numX: number; numY: number; numAnchor: SvgTextAnchor; numRotate?: number;
    };
    const pls: PL[] = [];

    // Left: top-to-bottom, centered vertically
    const lSpan = (leftPins.length - 1) * pinSpacing;
    const lStartY = bodyY + (bodyH - lSpan) / 2;
    leftPins.forEach((pin, i) => {
      const y = lStartY + i * pinSpacing;
      pls.push({
        pin,
        stubX1: bodyX - stubLen, stubY1: y, stubX2: bodyX, stubY2: y,
        dotX: bodyX - stubLen, dotY: y,
        nameX: bodyX + 4, nameY: y, nameAnchor: "start",
        numX: bodyX - stubLen - 3, numY: y, numAnchor: "end",
      });
    });

    // Right: bottom-to-top (counter-clockwise)
    const rSpan = (rightPins.length - 1) * pinSpacing;
    const rStartY = bodyY + (bodyH - rSpan) / 2;
    rightPins.forEach((pin, i) => {
      const y = rStartY + (rightPins.length - 1 - i) * pinSpacing;
      pls.push({
        pin,
        stubX1: bodyX + bodyW, stubY1: y, stubX2: bodyX + bodyW + stubLen, stubY2: y,
        dotX: bodyX + bodyW + stubLen, dotY: y,
        nameX: bodyX + bodyW - 4, nameY: y, nameAnchor: "end",
        numX: bodyX + bodyW + stubLen + 3, numY: y, numAnchor: "start",
      });
    });

    // Top: right-to-left (counter-clockwise), names rotated 90 reading from body outward
    const tSpan = (topPins.length - 1) * pinSpacing;
    const tStartX = bodyX + (bodyW - tSpan) / 2;
    topPins.forEach((pin, i) => {
      const x = tStartX + (topPins.length - 1 - i) * pinSpacing;
      pls.push({
        pin,
        stubX1: x, stubY1: bodyY - stubLen, stubX2: x, stubY2: bodyY,
        dotX: x, dotY: bodyY - stubLen,
        nameX: x + 2, nameY: bodyY + 6, nameAnchor: "end", nameRotate: -90,
        numX: x, numY: bodyY - stubLen - 4, numAnchor: "middle",
      });
    });

    // Bottom: left-to-right, names rotated 90 reading from body outward
    const bSpan = (bottomPins.length - 1) * pinSpacing;
    const bStartX = bodyX + (bodyW - bSpan) / 2;
    bottomPins.forEach((pin, i) => {
      const x = bStartX + i * pinSpacing;
      const bEdge = bodyY + bodyH;
      pls.push({
        pin,
        stubX1: x, stubY1: bEdge, stubX2: x, stubY2: bEdge + stubLen,
        dotX: x, dotY: bEdge + stubLen,
        nameX: x - 2, nameY: bEdge - 6, nameAnchor: "end", nameRotate: 90,
        numX: x, numY: bEdge + stubLen + 10, numAnchor: "middle",
      });
    });

    const margin = 8;
    const viewBox = `${-margin} ${-margin} ${totalW + margin * 2} ${totalH + margin * 2}`;

    return { bodyX, bodyY, bodyW, bodyH, pls, viewBox };
  }, [pins]);

  if (pins.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
        No pins defined
      </div>
    );
  }

  const fs = Math.max(8, Math.min(12, 160 / (pins.length + 1)));

  return (
    <svg
      viewBox={layout.viewBox}
      className="h-full w-full"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Body rectangle — Capture style: blue border, white fill */}
      <rect
        x={layout.bodyX}
        y={layout.bodyY}
        width={layout.bodyW}
        height={layout.bodyH}
        fill="white"
        stroke="#2563eb"
        strokeWidth={1.5}
        strokeDasharray="4 2"
      />

      {/* Part name centered in body */}
      {partName && (
        <text
          x={layout.bodyX + layout.bodyW / 2}
          y={layout.bodyY + layout.bodyH / 2}
          textAnchor="middle"
          dominantBaseline="central"
          fill="#1e40af"
          fontSize={fs + 3}
          fontWeight="bold"
        >
          {partName}
        </text>
      )}

      {/* Pins */}
      {layout.pls.map((pl) => (
        <g key={`${pl.pin.pinNumber}-${pl.pin.pinName}`}>
          {/* Pin stub line — red like Capture */}
          <line
            x1={pl.stubX1} y1={pl.stubY1}
            x2={pl.stubX2} y2={pl.stubY2}
            stroke="#dc2626"
            strokeWidth={1}
          />

          {/* Connection dot — at the outer end of stub */}
          <circle
            cx={pl.dotX} cy={pl.dotY}
            r={1.5}
            fill="#dc2626"
          />

          {/* Pin name (inside body) — blue */}
          <text
            x={pl.nameX}
            y={pl.nameY}
            textAnchor={pl.nameAnchor}
            dominantBaseline="central"
            fill="#1e40af"
            fontSize={fs}
            fontWeight="600"
            transform={pl.nameRotate ? `rotate(${pl.nameRotate} ${pl.nameX} ${pl.nameY})` : undefined}
          >
            {pl.pin.pinName}
          </text>

          {/* Pin number (outside) — dark gray */}
          <text
            x={pl.numX}
            y={pl.numY}
            textAnchor={pl.numAnchor}
            dominantBaseline="central"
            fill="#374151"
            fontSize={fs - 1}
            transform={pl.numRotate ? `rotate(${pl.numRotate} ${pl.numX} ${pl.numY})` : undefined}
          >
            {pl.pin.pinNumber}
          </text>
        </g>
      ))}
    </svg>
  );
}
