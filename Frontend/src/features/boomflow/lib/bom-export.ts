import type { CapturePropertyManagerItem } from "@/features/boomflow/types";

export type BomExportMode = "grouped" | "flat";
export type BomNcMode = "keep" | "bottom" | "exclude";
export type BomExportFormat = "xlsx" | "csv" | "tsv";
export type BomFormatPreset = "default" | "jlcpcb";

export type BomMatrixColumn =
  | { kind: "index"; key: string; header: string }
  | { kind: "qty"; key: string; header: string }
  | { kind: "refdes"; key: string; header: string }
  | { kind: "prop"; key: string; propName: string; header: string };

export interface BomRefDesEntry {
  refdes: string;
  item: CapturePropertyManagerItem;
}

export interface BomPreviewRow {
  rowKey: string;
  index: number;
  quantity: number;
  refdesEntries: BomRefDesEntry[];
  refdesText: string;
  values: Record<string, string>;
  isNc: boolean;
}

export interface BomBuildResult {
  rows: BomPreviewRow[];
  totalComponents: number;
  uniqueLines: number;
  ncComponents: number;
  excludedNcComponents: number;
}

const NATURAL_COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base"
});

export function isNcValue(value: string): boolean {
  const trimmed = value.trim();
  return /^nc\//i.test(trimmed) || /^nc$/i.test(trimmed);
}

/**
 * Resolves the physical package RefDes for BOM counting.
 * For multi-unit split parts (e.g. Part Reference "U1A"/"U1B", Reference "U1"),
 * returns packageRef = "U1" with isMultiUnit = true so BOM counts U1 as Qty=1.
 */
function resolvePackageRefDes(
  item: CapturePropertyManagerItem,
  getDisplayValue: (item: CapturePropertyManagerItem, propName: string) => string
): { displayRef: string; packageKey: string | null } {
  const partRef = (getDisplayValue(item, "Part Reference") || item.refdes || "").trim();
  const rawPkgRef = (item.properties["Reference"] || "").trim();

  if (
    rawPkgRef &&
    partRef &&
    partRef === item.refdes.trim() &&
    partRef.length > rawPkgRef.length &&
    partRef.toUpperCase().startsWith(rawPkgRef.toUpperCase())
  ) {
    const suffix = partRef.slice(rawPkgRef.length);
    if (/^[A-Za-z]+$/.test(suffix)) {
      return {
        displayRef: rawPkgRef,
        packageKey: rawPkgRef.toUpperCase()
      };
    }
  }

  return {
    displayRef: partRef || rawPkgRef || "-",
    packageKey: null
  };
}

export function buildBomPreviewRows(options: {
  items: CapturePropertyManagerItem[];
  getDisplayValue: (item: CapturePropertyManagerItem, propName: string) => string;
  columns: string[];
  mode: BomExportMode;
  ncMode: BomNcMode;
  separator: string;
}): BomBuildResult {
  const { items, getDisplayValue, columns, mode, ncMode, separator } = options;
  const effectiveCols = columns.length > 0 ? columns : ["Value", "PCB Footprint"];
  const sep = separator === "" ? "," : separator;

  let ncComponents = 0;
  let excludedNcComponents = 0;

  // Deduplicate multi-unit split parts (e.g. U1A + U1B -> U1) in grouped mode
  const seenMultiUnitPackages = new Set<string>();
  const prepared: Array<{
    item: CapturePropertyManagerItem;
    refdes: string;
    isNc: boolean;
    values: Record<string, string>;
  }> = [];

  for (const item of items) {
    const { displayRef, packageKey } = resolvePackageRefDes(item, getDisplayValue);
    if (mode === "grouped" && packageKey) {
      if (seenMultiUnitPackages.has(packageKey)) {
        continue;
      }
      seenMultiUnitPackages.add(packageKey);
    }

    const partValue = getDisplayValue(item, "Value");
    const nc = isNcValue(partValue);
    if (nc) {
      ncComponents++;
      if (ncMode === "exclude") {
        excludedNcComponents++;
        continue;
      }
    }

    const values: Record<string, string> = {};
    for (const col of effectiveCols) {
      values[col] = getDisplayValue(item, col).trim();
    }

    prepared.push({
      item,
      refdes: displayRef,
      isNc: nc,
      values
    });
  }

  if (mode === "flat") {
    const sorted = [...prepared].sort((a, b) => {
      if (ncMode === "bottom" && a.isNc !== b.isNc) {
        return a.isNc ? 1 : -1;
      }
      return NATURAL_COLLATOR.compare(a.refdes, b.refdes);
    });

    const rows: BomPreviewRow[] = sorted.map((entry, idx) => ({
      rowKey: `${entry.item.objectId || entry.item.objectKey || entry.refdes}::${idx}`,
      index: idx + 1,
      quantity: 1,
      refdesEntries: [{ refdes: entry.refdes, item: entry.item }],
      refdesText: entry.refdes,
      values: entry.values,
      isNc: entry.isNc
    }));

    return {
      rows,
      totalComponents: rows.length,
      uniqueLines: rows.length,
      ncComponents,
      excludedNcComponents
    };
  }

  // Grouped BOM mode: merge identical parts across selected columns
  const groupMap = new Map<
    string,
    {
      entries: BomRefDesEntry[];
      values: Record<string, string>;
      isNc: boolean;
    }
  >();

  for (const entry of prepared) {
    const keyParts = effectiveCols.map((col) => entry.values[col] ?? "");
    // Keep NC items isolated from non-NC items even if "Value" column was unchecked
    keyParts.push(entry.isNc ? "__NC__" : "__MOUNT__");
    const groupKey = keyParts.join("\u0000");

    const existing = groupMap.get(groupKey);
    if (existing) {
      existing.entries.push({ refdes: entry.refdes, item: entry.item });
    } else {
      groupMap.set(groupKey, {
        entries: [{ refdes: entry.refdes, item: entry.item }],
        values: entry.values,
        isNc: entry.isNc
      });
    }
  }

  const groupedList = Array.from(groupMap.entries()).map(([groupKey, group]) => {
    group.entries.sort((a, b) => NATURAL_COLLATOR.compare(a.refdes, b.refdes));
    return {
      groupKey,
      entries: group.entries,
      values: group.values,
      isNc: group.isNc,
      firstRef: group.entries[0]?.refdes ?? ""
    };
  });

  groupedList.sort((a, b) => {
    if (ncMode === "bottom" && a.isNc !== b.isNc) {
      return a.isNc ? 1 : -1;
    }
    return NATURAL_COLLATOR.compare(a.firstRef, b.firstRef);
  });

  const rows: BomPreviewRow[] = groupedList.map((group, idx) => ({
    rowKey: `${group.groupKey}::${idx}`,
    index: idx + 1,
    quantity: group.entries.length,
    refdesEntries: group.entries,
    refdesText: group.entries.map((e) => e.refdes).join(sep),
    values: group.values,
    isNc: group.isNc
  }));

  return {
    rows,
    totalComponents: prepared.length,
    uniqueLines: rows.length,
    ncComponents,
    excludedNcComponents
  };
}

export function buildJlcpcbPresetConfig(availableColumns: string[]): {
  columns: string[];
  headerAliases: Record<string, string>;
  separator: string;
  ncMode: BomNcMode;
  includeIndex: boolean;
  includeQty: boolean;
  mode: BomExportMode;
} {
  const findCol = (candidates: string[]): string | null => {
    for (const candidate of candidates) {
      const low = candidate.toLowerCase();
      const found = availableColumns.find((col) => col.trim().toLowerCase() === low);
      if (found) return found;
    }
    return null;
  };

  const valueCol = findCol(["Value", "Part Value", "Comment", "VAL"]);
  const footprintCol = findCol(["PCB Footprint", "Footprint", "PCB_Footprint", "Package"]);
  const lcscCol = findCol([
    "LCSC",
    "LCSC Part #",
    "LCSC Part",
    "LCSC_Part",
    "LCSC Code",
    "JLCPCB",
    "JLCPCB Part #",
    "Supplier Part",
    "立创编号"
  ]);

  const columns: string[] = [];
  const headerAliases: Record<string, string> = {
    __refdes__: "Designator"
  };

  if (valueCol) {
    columns.push(valueCol);
    headerAliases[valueCol] = "Comment";
  }
  if (footprintCol) {
    columns.push(footprintCol);
    headerAliases[footprintCol] = "Footprint";
  }
  if (lcscCol) {
    columns.push(lcscCol);
    headerAliases[lcscCol] = "LCSC Part #";
  }

  return {
    columns: columns.length > 0 ? columns : availableColumns.slice(0, 2),
    headerAliases,
    separator: ",",
    ncMode: "exclude",
    includeIndex: false,
    includeQty: false,
    mode: "grouped"
  };
}

export function buildBomTableMatrix(options: {
  rows: BomPreviewRow[];
  columns: string[];
  columnHeaders?: string[];
  orderedColumns?: BomMatrixColumn[];
  includeIndex: boolean;
  includeQty: boolean;
  labels: {
    index: string;
    qty: string;
    refdes: string;
  };
}): {
  headers: string[];
  dataRows: Array<Array<string | number>>;
} {
  const { rows, columns, columnHeaders, orderedColumns, includeIndex, includeQty, labels } = options;

  const resolvedCols: BomMatrixColumn[] = orderedColumns ?? [
    ...(includeIndex ? [{ kind: "index" as const, key: "__index__", header: labels.index }] : []),
    ...(includeQty ? [{ kind: "qty" as const, key: "__qty__", header: labels.qty }] : []),
    { kind: "refdes" as const, key: "__refdes__", header: labels.refdes },
    ...columns.map((col, idx) => ({
      kind: "prop" as const,
      key: col,
      propName: col,
      header: columnHeaders?.[idx]?.trim() || col
    }))
  ];

  const headers = resolvedCols.map((col) => col.header);
  const dataRows: Array<Array<string | number>> = rows.map((row) =>
    resolvedCols.map((col) => {
      if (col.kind === "index") return row.index;
      if (col.kind === "qty") return row.quantity;
      if (col.kind === "refdes") return row.refdesText;
      return row.values[col.propName] ?? "";
    })
  );

  return { headers, dataRows };
}

export function buildCsvContent(
  headers: string[],
  rows: Array<Array<string | number>>
): string {
  const escapeCsv = (raw: string | number): string => {
    const str = String(raw ?? "");
    return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const lines = [
    headers.map(escapeCsv).join(","),
    ...rows.map((r) => r.map(escapeCsv).join(","))
  ];
  // UTF-8 BOM so Microsoft Excel opens Chinese headers/values cleanly
  return `\uFEFF${lines.join("\r\n")}`;
}

export function buildTsvContent(
  headers: string[],
  rows: Array<Array<string | number>>
): string {
  const cleanCell = (raw: string | number): string =>
    String(raw ?? "").replace(/[\t\r\n]+/g, " ");
  return [
    headers.map(cleanCell).join("\t"),
    ...rows.map((r) => r.map(cleanCell).join("\t"))
  ].join("\n");
}

// ============================================================================
// Zero-dependency OpenXML .xlsx generator (strictly valid ZIP + SpreadsheetML)
// ============================================================================

const UTF8_ENCODER = new TextEncoder();

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function escapeXml(value: string): string {
  // Strip XML 1.0 illegal control characters while preserving tab (9), LF (10), CR (13)
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (
      (code >= 0 && code <= 8) ||
      code === 11 ||
      code === 12 ||
      (code >= 14 && code <= 31)
    ) {
      continue;
    }
    const ch = value[i];
    if (ch === "&") out += "&amp;";
    else if (ch === "<") out += "&lt;";
    else if (ch === ">") out += "&gt;";
    else if (ch === '"') out += "&quot;";
    else if (ch === "'") out += "&apos;";
    else out += ch;
  }
  return out;
}

function columnIndexToLetter(colIdxZeroBased: number): string {
  let n = colIdxZeroBased + 1;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function estimateExcelDisplayChars(text: string): number {
  let score = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    score += code > 255 ? 2 : 1.08;
  }
  return score;
}

function sanitizeSheetName(raw: string): string {
  const cleaned = raw.replace(/[:\\/?*[\]]/g, "_").trim();
  return (cleaned || "BOM").slice(0, 31);
}

function buildZipStore(entries: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = UTF8_ENCODER.encode(entry.name);
    const data = entry.data;
    const checksum = crc32(data);
    const size = data.length;

    // Local File Header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // signature
    lv.setUint16(4, 20, true); // version needed (2.0)
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // compression: STORE
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // extra length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // signature
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // compression: STORE
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true); // extra length
    cv.setUint16(32, 0, true); // comment length
    cv.setUint16(34, 0, true); // disk start
    cv.setUint16(36, 0, true); // internal attrs
    cv.setUint32(38, 0, true); // external attrs
    cv.setUint32(42, offset, true); // local header offset
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + size;
  }

  const centralDirSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const centralDirOffset = offset;

  // End of Central Directory (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralDirSize, true);
  ev.setUint32(16, centralDirOffset, true);
  ev.setUint16(20, 0, true);

  const totalSize = centralDirOffset + centralDirSize + eocd.length;
  const output = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of localParts) {
    output.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    output.set(part, pos);
    pos += part.length;
  }
  output.set(eocd, pos);
  return output;
}

export function buildXlsxBytes(
  sheetName: string,
  headers: string[],
  rows: Array<Array<string | number>>
): Uint8Array {
  const safeSheetName = sanitizeSheetName(sheetName);
  const colCount = Math.max(1, headers.length);

  // Auto-calculate sensible Excel column widths
  const colWidths = headers.map((header, colIdx) => {
    let maxChars = estimateExcelDisplayChars(header) + 3;
    const sampleLimit = Math.min(rows.length, 500);
    for (let r = 0; r < sampleLimit; r++) {
      const cell = rows[r]?.[colIdx];
      if (cell === undefined || cell === null) continue;
      const len = estimateExcelDisplayChars(String(cell)) + 2;
      if (len > maxChars) maxChars = len;
    }
    return Math.max(8, Math.min(48, Math.ceil(maxChars)));
  });

  const colsXml = colWidths
    .map(
      (width, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`
    )
    .join("");

  const headerCellsXml = headers
    .map((text, colIdx) => {
      const ref = `${columnIndexToLetter(colIdx)}1`;
      return `<c r="${ref}" t="inlineStr" s="1"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
    })
    .join("");

  const rowXmlList: string[] = [
    `<row r="1" ht="22" customHeight="1">${headerCellsXml}</row>`
  ];

  for (let r = 0; r < rows.length; r++) {
    const excelRow = r + 2;
    const cells = rows[r] ?? [];
    const cellsXml = cells
      .map((val, colIdx) => {
        const ref = `${columnIndexToLetter(colIdx)}${excelRow}`;
        if (typeof val === "number" && Number.isFinite(val)) {
          return `<c r="${ref}" s="3"><v>${val}</v></c>`;
        }
        const str = String(val ?? "");
        return `<c r="${ref}" t="inlineStr" s="2"><is><t xml:space="preserve">${escapeXml(str)}</t></is></c>`;
      })
      .join("");
    rowXmlList.push(`<row r="${excelRow}">${cellsXml}</row>`);
  }

  const lastColLetter = columnIndexToLetter(colCount - 1);
  const lastRowNum = Math.max(1, rows.length + 1);

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `</Types>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets><sheet name="${escapeXml(safeSheetName)}" sheetId="1" r:id="rId1"/></sheets>` +
    `</workbook>`;

  const workbookRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="2">` +
    `<font><sz val="10"/><name val="Calibri"/></font>` +
    `<font><b/><sz val="10"/><name val="Calibri"/></font>` +
    `</fonts>` +
    `<fills count="3">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="2">` +
    `<border><left/><right/><top/><bottom/><diagonal/></border>` +
    `<border>` +
    `<left style="thin"><color rgb="FFCBD5E1"/></left>` +
    `<right style="thin"><color rgb="FFCBD5E1"/></right>` +
    `<top style="thin"><color rgb="FFCBD5E1"/></top>` +
    `<bottom style="thin"><color rgb="FFCBD5E1"/></bottom>` +
    `<diagonal/>` +
    `</border>` +
    `</borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="4">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>` +
    `</cellXfs>` +
    `</styleSheet>`;

  const sheetXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="18"/>` +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${rowXmlList.join("")}</sheetData>` +
    `<autoFilter ref="A1:${lastColLetter}${lastRowNum}"/>` +
    `</worksheet>`;

  return buildZipStore([
    { name: "[Content_Types].xml", data: UTF8_ENCODER.encode(contentTypesXml) },
    { name: "_rels/.rels", data: UTF8_ENCODER.encode(rootRelsXml) },
    { name: "xl/workbook.xml", data: UTF8_ENCODER.encode(workbookXml) },
    { name: "xl/_rels/workbook.xml.rels", data: UTF8_ENCODER.encode(workbookRelsXml) },
    { name: "xl/styles.xml", data: UTF8_ENCODER.encode(stylesXml) },
    { name: "xl/worksheets/sheet1.xml", data: UTF8_ENCODER.encode(sheetXml) }
  ]);
}
