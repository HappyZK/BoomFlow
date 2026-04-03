import type { PackageTemplate, PinDefinition, PinSide } from "@/features/boomflow/types";

/**
 * Generate default pin definitions based on package template and pin count.
 */
export function inferPins(template: PackageTemplate, pinCount: number): PinDefinition[] {
  if (template.family === "passive") {
    return inferPassivePins(pinCount);
  }
  switch (template.pinArrangement) {
    case "dual":
      return inferDualPins(pinCount);
    case "quad":
      return inferQuadPins(pinCount);
    case "grid":
      return inferGridPins(pinCount);
    default:
      return inferDualPins(pinCount);
  }
}

function inferPassivePins(pinCount: number): PinDefinition[] {
  if (pinCount === 2) {
    return [
      { pinNumber: "1", pinName: "1", pinFunction: "PASSIVE", side: "left" },
      { pinNumber: "2", pinName: "2", pinFunction: "PASSIVE", side: "right" },
    ];
  }
  return Array.from({ length: pinCount }, (_, i) => ({
    pinNumber: String(i + 1),
    pinName: String(i + 1),
    pinFunction: "PASSIVE" as const,
    side: (i < pinCount / 2 ? "left" : "right") as PinSide,
  }));
}

function inferDualPins(pinCount: number): PinDefinition[] {
  const half = Math.ceil(pinCount / 2);
  const pins: PinDefinition[] = [];
  for (let i = 0; i < half; i++) {
    pins.push({
      pinNumber: String(i + 1),
      pinName: `P${i + 1}`,
      pinFunction: "IO",
      side: "left",
    });
  }
  for (let i = 0; i < pinCount - half; i++) {
    pins.push({
      pinNumber: String(pinCount - i),
      pinName: `P${pinCount - i}`,
      pinFunction: "IO",
      side: "right",
    });
  }
  return pins;
}

function inferQuadPins(pinCount: number): PinDefinition[] {
  // Standard IC pin numbering: Pin 1 at top-left, counter-clockwise
  // Left side (top to bottom) → Bottom (left to right) → Right (bottom to top) → Top (right to left)
  const perSide = Math.floor(pinCount / 4);
  const remainder = pinCount - 4 * perSide;
  const pins: PinDefinition[] = [];
  const sides: { side: PinSide; count: number }[] = [
    { side: "left",   count: perSide + (remainder > 0 ? 1 : 0) },
    { side: "bottom", count: perSide + (remainder > 1 ? 1 : 0) },
    { side: "right",  count: perSide + (remainder > 2 ? 1 : 0) },
    { side: "top",    count: perSide },
  ];
  let pinNum = 1;
  for (const { side, count } of sides) {
    for (let i = 0; i < count; i++) {
      pins.push({
        pinNumber: String(pinNum),
        pinName: `P${pinNum}`,
        pinFunction: "IO",
        side,
      });
      pinNum++;
    }
  }
  return pins;
}

function inferGridPins(pinCount: number): PinDefinition[] {
  const gridSize = Math.ceil(Math.sqrt(pinCount));
  const pins: PinDefinition[] = [];
  let count = 0;
  for (let row = 0; row < gridSize && count < pinCount; row++) {
    const rowLetter = String.fromCharCode(65 + row);
    for (let col = 1; col <= gridSize && count < pinCount; col++) {
      pins.push({
        pinNumber: `${rowLetter}${col}`,
        pinName: `${rowLetter}${col}`,
        pinFunction: "IO",
        side: "left",
      });
      count++;
    }
  }
  return pins;
}

/**
 * Parse a CSV string into pin definitions.
 * Expected columns: pinNumber (or pin), pinName (or name), pinFunction (optional), side (optional)
 */
export function parsePinCsv(csvText: string): PinDefinition[] {
  const lines = csvText.trim().split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];

  const header = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const numIdx = header.indexOf("pinnumber") >= 0 ? header.indexOf("pinnumber") : header.indexOf("pin");
  const nameIdx = header.indexOf("pinname") >= 0 ? header.indexOf("pinname") : header.indexOf("name");
  const funcIdx = header.indexOf("pinfunction") >= 0 ? header.indexOf("pinfunction") : header.indexOf("function");
  const sideIdx = header.indexOf("side");

  if (numIdx < 0) return [];

  return lines.slice(1).map((line) => {
    const cols = line.split(",").map((c) => c.trim());
    return {
      pinNumber: cols[numIdx] || "",
      pinName: cols[nameIdx >= 0 ? nameIdx : numIdx] || cols[numIdx] || "",
      pinFunction: (cols[funcIdx] as PinDefinition["pinFunction"]) || "IO",
      side: (cols[sideIdx] as PinSide) || "left",
    };
  }).filter((p) => p.pinNumber);
}
