// edif-generator.cjs
// Generates EDIF (.edf) files for OrCAD Capture symbol import.
// Ported from the TCL createSymbolViaEdif procedure in capture_bridge.tcl.

"use strict";

const fs = require("fs");
const path = require("path");

/**
 * Convert a name to a valid EDIF identifier: `&` prefix, non-alphanumeric
 * chars (except underscore) replaced by 'M' (SamacSys convention).
 * @param {string} name
 * @returns {string}
 */
function edifIdentifier(name) {
  const safe = name.replace(/[^A-Za-z0-9_]/g, "M");
  return `&${safe}`;
}

/**
 * Determine designator prefix from packageType string.
 * @param {string} packageType
 * @returns {string}
 */
function designatorFromPackage(packageType) {
  if (!packageType) return "IC";
  const upper = packageType.toUpperCase();
  if (upper.startsWith("RES"))  return "R";
  if (upper.startsWith("CAP"))  return "C";
  if (upper.startsWith("IND"))  return "L";
  if (upper.startsWith("DIO"))  return "D";
  if (upper.startsWith("LED"))  return "D";
  if (upper.startsWith("TRAN")) return "Q";
  if (upper.startsWith("FET"))  return "Q";
  if (upper.startsWith("MOS"))  return "Q";
  if (upper.startsWith("CON"))  return "J";
  return "IC";
}

/**
 * Round up to the nearest multiple of 100.
 * @param {number} v
 * @returns {number}
 */
function roundUpGrid(v, grid) {
  return Math.ceil(v / grid) * grid;
}

/**
 * Generate an EDIF (.edf) file for a schematic symbol.
 *
 * @param {Object} options
 * @param {string} options.partName       - Part name
 * @param {string} options.outputDir      - Output directory path
 * @param {string} options.packageType    - Package type (e.g., "SOP-8", "0402")
 * @param {Array}  options.pins           - Array of { pinNumber, pinName, pinFunction, side }
 * @returns {{ edfPath: string }}         - Path to the generated .edf file
 */
function generateEdif({ partName, outputDir, packageType, pins }) {
  // Ensure output directory exists
  fs.mkdirSync(outputDir, { recursive: true });

  const edfPath = path.join(outputDir, `${partName}.edf`);
  const cfgPath = path.join(outputDir, "EDI2CAP.CFG");

  // Deduplicate pin names — EDIF requires unique identifiers per port.
  // Append _1, _2 etc. for duplicates (same approach as SamacSys).
  const nameCount = {};
  const uniquePins = pins.map((pin) => {
    const name = pin.pinName || pin.pinNumber || "P";
    if (!nameCount[name]) {
      nameCount[name] = 0;
    }
    nameCount[name]++;
    return { ...pin, _origName: name };
  });
  // Second pass: rename duplicates
  const nameIndex = {};
  for (const pin of uniquePins) {
    const name = pin._origName;
    if (nameCount[name] > 1) {
      if (!nameIndex[name]) nameIndex[name] = 0;
      nameIndex[name]++;
      pin.pinName = `${name}_${nameIndex[name]}`;
    }
  }

  // Classify pins by side
  let leftPins = [];
  let rightPins = [];
  let topPins = [];
  let bottomPins = [];

  // Check if this is a quad package (pins on all 4 sides)
  const hasFourSides = uniquePins.some(p => p.side === "top") && uniquePins.some(p => p.side === "bottom")
                    && uniquePins.some(p => p.side === "left") && uniquePins.some(p => p.side === "right");

  if (hasFourSides) {
    // Quad package: re-assign pins by pin number in counter-clockwise order
    // Sort by pin number numerically
    const sorted = [...uniquePins].sort((a, b) => {
      const na = parseInt(a.pinNumber, 10) || 0;
      const nb = parseInt(b.pinNumber, 10) || 0;
      return na - nb;
    });
    const total = sorted.length;
    const perSide = Math.floor(total / 4);
    const rem = total - 4 * perSide;
    const leftCount   = perSide + (rem > 0 ? 1 : 0);
    const bottomCount = perSide + (rem > 1 ? 1 : 0);
    const rightCount  = perSide + (rem > 2 ? 1 : 0);
    const topCount    = perSide;

    let idx = 0;
    for (let i = 0; i < leftCount; i++)   { sorted[idx].side = "left";   leftPins.push(sorted[idx]);   idx++; }
    for (let i = 0; i < bottomCount; i++) { sorted[idx].side = "bottom"; bottomPins.push(sorted[idx]); idx++; }
    for (let i = 0; i < rightCount; i++)  { sorted[idx].side = "right";  rightPins.push(sorted[idx]);  idx++; }
    for (let i = 0; i < topCount; i++)    { sorted[idx].side = "top";    topPins.push(sorted[idx]);    idx++; }
  } else {
    // Non-quad: respect user-assigned sides
    for (const pin of uniquePins) {
      const side = (pin.side || "left").toLowerCase();
      switch (side) {
        case "right":  rightPins.push(pin);  break;
        case "top":    topPins.push(pin);    break;
        case "bottom": bottomPins.push(pin); break;
        default:       leftPins.push(pin);   break;
      }
    }
  }

  const maxVertical = Math.max(leftPins.length, rightPins.length);
  const maxHorizontal = Math.max(topPins.length, bottomPins.length);
  const pinSpacing = 20;
  const pinStub = 20;
  const charWidth = 12; // approximate width per character in EDIF units

  const isQuad = topPins.length > 0 || bottomPins.length > 0;

  // Longest pin names per side
  const maxLeftName = leftPins.reduce((m, p) => Math.max(m, p.pinName.length), 0);
  const maxRightName = rightPins.reduce((m, p) => Math.max(m, p.pinName.length), 0);
  const maxTopName = topPins.reduce((m, p) => Math.max(m, p.pinName.length), 0);
  const maxBottomName = bottomPins.reduce((m, p) => Math.max(m, p.pinName.length), 0);

  // Width needed for left+right pin names not to overlap
  let nameBasedWidth = 0;
  if (leftPins.length > 0 && rightPins.length > 0) {
    nameBasedWidth = (maxLeftName + maxRightName + 4) * charWidth;
  } else if (leftPins.length > 0) {
    nameBasedWidth = (maxLeftName + 2) * charWidth;
  } else if (rightPins.length > 0) {
    nameBasedWidth = (maxRightName + 2) * charWidth;
  }

  // Width needed for top/bottom pins to fit horizontally
  const horizontalPinSpan = (maxHorizontal + 1) * pinSpacing;

  // Height needed for top/bottom pin names (vertical text) not to overlap with left/right pins
  // Top/bottom pin names are rendered vertically, so they take charWidth * nameLength in height
  let topBottomNameHeight = 0;
  if (isQuad) {
    topBottomNameHeight = Math.max(maxTopName, maxBottomName, 0) * charWidth;
  }

  // Height needed for left/right pins span
  const verticalPinSpan = (maxVertical + 1) * pinSpacing;

  // Body dimensions
  let bodyWidth = Math.max(horizontalPinSpan, nameBasedWidth, 40);
  let bodyHeight = Math.max(verticalPinSpan, 40);

  // For quad packages: body must be tall enough for pin spans + vertical text clearance
  if (isQuad) {
    bodyHeight = Math.max(bodyHeight, verticalPinSpan + topBottomNameHeight * 2);
    // Make it square-ish for QFN/QFP — use the larger dimension
    const maxDim = Math.max(bodyWidth, bodyHeight);
    bodyWidth = maxDim;
    bodyHeight = maxDim;
  }

  bodyWidth = roundUpGrid(bodyWidth, pinSpacing);
  bodyHeight = roundUpGrid(bodyHeight, pinSpacing);

  const designator = designatorFromPackage(packageType);
  const partIdent = edifIdentifier(partName);

  // Timestamp
  const now = new Date();
  const ts = {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
    hour: now.getHours(),
    min: now.getMinutes(),
    sec: now.getSeconds(),
  };

  // --- Build EDIF content ---
  let edf = "";
  edf += "\n";
  edf += "(EDIF\n";
  edf += `  (rename ${partIdent} "${partName}")\n`;
  edf += "  (EDIFVersion 2 0 0)\n";
  edf += "  (EDIFLevel 0)\n";
  edf += "  (keywordMap (keywordLevel 0))\n";
  edf += "  (status\n";
  edf += "    (written\n";
  edf += `      (timestamp ${ts.year} ${ts.month} ${ts.day} ${ts.hour} ${ts.min} ${ts.sec})\n`;
  edf += '      (program "BoomFlow"\n';
  edf += '        (version "1.0"))))\n';
  edf += "  (library\n";
  edf += `  (rename ${partIdent} "${partName}")\n`;
  edf += "    (EDIFLevel 0)\n";
  edf += "    (technology\n";
  edf += "      (numberDefinition (scale 1 (e 254 -6) (unit DISTANCE)))\n";
  edf += "      (userData GRIDRESOLUTION (integer 50 50))\n";
  edf += "      (figureGroup DEFAULT (pathWidth 1) (textHeight 10))\n";
  edf += "      (figureGroup PROPERTY (pathWidth 1) (textHeight 9))\n";
  edf += "      (figureGroup PINNUMBER (pathWidth 1) (textHeight 9))\n";
  edf += "      (figureGroup PINNAME (pathWidth 1) (textHeight 9))\n";
  edf += "      (figureGroup COMMENT (pathWidth 1) (textHeight 9))\n";
  edf += "      (figureGroup PIN (pathWidth 1) (textHeight 9))\n";
  edf += "      (figureGroup GRAPHIC (pathWidth 1) (textHeight 10))\n";
  edf += "    )\n";
  edf += "    (cell\n";
  edf += `      (rename ${partIdent} "${partName}")\n`;
  edf += "      (cellType GENERIC)\n";
  edf += "      (view\n";
  edf += '        (rename NORMAL "Normal")\n';
  edf += "        (viewType SCHEMATIC)\n";
  edf += "        (interface\n";
  edf += `          (designator "${designator}")\n`;
  edf += `          (property (rename PACKAGENAME "PackageName") (string "${partName}"))\n`;
  edf += '          (property (rename ISHETEROGENEOUS "IsHeterogeneous") (string "False"))\n';
  edf += '          (property (rename DEVICESINVIEW "DevicesInView") (string "1"))\n';
  edf += '          (property (rename DEVICESINPACKAGE "DevicesInPackage") (string "1"))\n';
  edf += '          (property (rename DEVICEDESIGNATOR "DeviceDesignator") (string "A"))\n';
  edf += '          (property (rename DEVICENUMBERING "DeviceNumbering") (string "Alpha"))\n';
  edf += '          (property (rename VALUE "Value") (string "Value"))\n';

  // --- Port definitions (use uniquePins so names match portImplementation) ---
  let orderIndex = 0;
  for (const pin of uniquePins) {
    const pinIdent = edifIdentifier(pin.pinName);
    edf += "          (port\n";
    edf += `            (rename ${pinIdent} "${pin.pinName}")\n`;
    edf += `            (designator "${pin.pinNumber}")\n`;
    edf += `            (property (rename ORDER "Order") (string "${orderIndex}") (owner "OrCAD"))\n`;
    edf += "          )\n";
    orderIndex++;
  }

  // --- Symbol section ---
  edf += "          (symbol\n";

  // Center pins within body
  // Left/right: distribute vertically centered in body
  const leftTotalSpan = (leftPins.length - 1) * pinSpacing;
  const leftStartY = -(bodyHeight - leftTotalSpan) / 2;

  const rightTotalSpan = (rightPins.length - 1) * pinSpacing;
  const rightStartY = -(bodyHeight - rightTotalSpan) / 2;

  // Top/bottom: distribute horizontally centered in body
  const topTotalSpan = (topPins.length - 1) * pinSpacing;
  const topStartX = (bodyWidth - topTotalSpan) / 2;

  const bottomTotalSpan = (bottomPins.length - 1) * pinSpacing;
  const bottomStartX = (bodyWidth - bottomTotalSpan) / 2;

  // Left pins
  let yPos = leftStartY;
  for (const pin of leftPins) {
    const pinIdent = edifIdentifier(pin.pinName);
    edf += "            (portImplementation\n";
    edf += `              (name ${pinIdent} (display PINNAME))\n`;
    edf += "              (keywordDisplay DESIGNATOR (display PINNUMBER))\n";
    edf += `              (figure PIN (path (pointList (pt ${-pinStub} ${yPos}) (pt 0 ${yPos}))))\n`;
    edf += `              (connectLocation (figure GRAPHIC (dot (pt ${-pinStub} ${yPos}))))\n`;
    edf += "            )\n";
    yPos -= pinSpacing;
  }

  // Right pins — first right pin at bottom, going up (counter-clockwise: bottom-to-top)
  yPos = rightStartY - rightTotalSpan;
  for (const pin of rightPins) {
    const pinIdent = edifIdentifier(pin.pinName);
    const rightEdge = bodyWidth;
    const rightConnect = bodyWidth + pinStub;
    edf += "            (portImplementation\n";
    edf += `              (name ${pinIdent} (display PINNAME))\n`;
    edf += "              (keywordDisplay DESIGNATOR (display PINNUMBER))\n";
    edf += `              (figure PIN (path (pointList (pt ${rightEdge} ${yPos}) (pt ${rightConnect} ${yPos}))))\n`;
    edf += `              (connectLocation (figure GRAPHIC (dot (pt ${rightConnect} ${yPos}))))\n`;
    edf += "            )\n";
    yPos += pinSpacing;
  }

  // Top pins — first top pin at right, last at left (counter-clockwise: right-to-left)
  let xPos = topStartX + topTotalSpan;
  for (const pin of topPins) {
    const pinIdent = edifIdentifier(pin.pinName);
    edf += "            (portImplementation\n";
    edf += `              (name ${pinIdent} (display PINNAME))\n`;
    edf += "              (keywordDisplay DESIGNATOR (display PINNUMBER))\n";
    edf += `              (figure PIN (path (pointList (pt ${xPos} ${pinStub}) (pt ${xPos} 0))))\n`;
    edf += `              (connectLocation (figure GRAPHIC (dot (pt ${xPos} ${pinStub}))))\n`;
    edf += "            )\n";
    xPos -= pinSpacing;
  }

  // Bottom pins
  xPos = bottomStartX;
  for (const pin of bottomPins) {
    const pinIdent = edifIdentifier(pin.pinName);
    const bottomEdge = -bodyHeight;
    const bottomConnect = -(bodyHeight + pinStub);
    edf += "            (portImplementation\n";
    edf += `              (name ${pinIdent} (display PINNAME))\n`;
    edf += "              (keywordDisplay DESIGNATOR (display PINNUMBER))\n";
    edf += `              (figure PIN (path (pointList (pt ${xPos} ${bottomConnect}) (pt ${xPos} ${bottomEdge}))))\n`;
    edf += `              (connectLocation (figure GRAPHIC (dot (pt ${xPos} ${bottomConnect}))))\n`;
    edf += "            )\n";
    xPos += pinSpacing;
  }

  // Body rectangle
  const bH = -bodyHeight;
  edf += "            (figure GRAPHIC\n";
  edf += "              (path\n";
  edf += "                (pointList\n";
  edf += "                  (pt 0 0)\n";
  edf += `                  (pt ${bodyWidth} 0)\n`;
  edf += `                  (pt ${bodyWidth} ${bH})\n`;
  edf += `                  (pt 0 ${bH})\n`;
  edf += "                  (pt 0 0)\n";
  edf += "                )\n";
  edf += "              )\n";
  edf += "            )\n";

  // Designator and Value labels
  const labelX = bodyWidth + 2;
  const labelY1 = 2;
  const labelY2 = -8;
  edf += `            (keywordDisplay DESIGNATOR (display PROPERTY (justify LOWERLEFT) (orientation R0) (origin (pt ${labelX} ${labelY1}))))\n`;
  edf += `            (propertyDisplay &VALUE (display PROPERTY (justify LOWERLEFT) (orientation R0) (origin (pt ${labelX} ${labelY2}))))\n`;

  // Close symbol, interface, view, cell, library, EDIF
  edf += "          )\n";
  edf += "        )\n";
  edf += "      )\n";
  edf += "    )\n";
  edf += "  )\n";
  edf += ")\n";

  // --- Write .edf file ---
  fs.writeFileSync(edfPath, edf, "utf-8");

  // --- Write EDI2CAP.CFG ---
  let cfg = "";
  cfg += ";>------- Configuration parameters: -------<\n";
  cfg += ";>------Check EDIF2CAP.PDF for details ----<\n";
  cfg += "\n";
  cfg += "[OrCAD Writer]\n";
  cfg += "\n";
  cfg += "SuppressWarnings = 0\n";
  cfg += "ConvertOnlyLibs = 0\n";
  cfg += "UnitMeasurement = default\n";
  cfg += "PinToPin = 0\n";
  cfg += "Grid = 0\n";
  cfg += "EnableOffgridObjects = 0\n";
  cfg += "GenerateIniFile = 1\n";
  cfg += "OrcadConventions = 1\n";
  cfg += "UseDesignatorsForPackaging = 1\n";
  cfg += "DesignatorsEndOnLetters = 0\n";
  cfg += "DesignatorsSameInHierarchy = 1\n";
  cfg += "GeneratePinNumbers = 0\n";
  cfg += "GeneratePortSymbols = 1\n";
  cfg += "GenerateOffPageConnectors = 0\n";
  cfg += "GenerationVisible = 1\n";
  cfg += 'CaptureLibsWithUserPackages = ""\n';
  cfg += 'SystemNetNamePrefix = ""\n';
  cfg += "BackgroundTextScale = 0.8\n";
  cfg += "DefaultNetNameScale = 0.3\n";
  cfg += "StandardPageSize = 0\n";
  cfg += "EliminatePageText = 0\n";
  cfg += "SmashTitleBlock = 0\n";
  cfg += "PinDisplayStyle = orcad\n";
  cfg += 'TopView = ""\n';
  cfg += "ComponentsMode = 0\n";
  cfg += "ReplacePartWithNoPinsWithTitleBlock = 0\n";
  cfg += "ChangeBusBaseThatEndsOnDigit = 0\n";
  cfg += "ProcessBackAnnotation = 1\n";
  cfg += "\n";
  cfg += "[Mapper]\n";

  fs.writeFileSync(cfgPath, cfg, "utf-8");

  return { edfPath: edfPath.replace(/\\/g, "/") };
}

module.exports = { generateEdif };
