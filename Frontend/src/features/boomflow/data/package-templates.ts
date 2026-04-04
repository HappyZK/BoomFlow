import type { PackageTemplate } from "@/features/boomflow/types";

// IPC-7351B Nominal density level dimensions (mm)
export const PASSIVE_TEMPLATES: PackageTemplate[] = [
  {
    id: "0201", name: "0201 (0603 Metric)", family: "passive",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 0.6, bodyWidthMm: 0.3,
    padLengthMm: 0.3, padWidthMm: 0.3,
    pitchMm: 0, padSpacingMm: 0.5,
    silkMarginMm: 0.1, courtyardMarginMm: 0.1
  },
  {
    id: "0402", name: "0402 (1005 Metric)", family: "passive",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 1.0, bodyWidthMm: 0.5,
    padLengthMm: 0.5, padWidthMm: 0.5,
    pitchMm: 0, padSpacingMm: 0.9,
    silkMarginMm: 0.1, courtyardMarginMm: 0.15
  },
  {
    id: "0603", name: "0603 (1608 Metric)", family: "passive",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 1.6, bodyWidthMm: 0.8,
    padLengthMm: 0.6, padWidthMm: 0.9,
    pitchMm: 0, padSpacingMm: 1.5,
    silkMarginMm: 0.1, courtyardMarginMm: 0.2
  },
  {
    id: "0805", name: "0805 (2012 Metric)", family: "passive",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 2.0, bodyWidthMm: 1.25,
    padLengthMm: 0.7, padWidthMm: 1.3,
    pitchMm: 0, padSpacingMm: 1.8,
    silkMarginMm: 0.1, courtyardMarginMm: 0.2
  },
  {
    id: "1206", name: "1206 (3216 Metric)", family: "passive",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 3.2, bodyWidthMm: 1.6,
    padLengthMm: 0.9, padWidthMm: 1.7,
    pitchMm: 0, padSpacingMm: 2.8,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "1210", name: "1210 (3225 Metric)", family: "passive",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 3.2, bodyWidthMm: 2.5,
    padLengthMm: 0.9, padWidthMm: 2.6,
    pitchMm: 0, padSpacingMm: 2.8,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "2010", name: "2010 (5025 Metric)", family: "passive",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 5.0, bodyWidthMm: 2.5,
    padLengthMm: 1.0, padWidthMm: 2.6,
    pitchMm: 0, padSpacingMm: 4.4,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "2512", name: "2512 (6332 Metric)", family: "passive",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 6.3, bodyWidthMm: 3.2,
    padLengthMm: 1.0, padWidthMm: 3.3,
    pitchMm: 0, padSpacingMm: 5.6,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  }
];

export const IC_TEMPLATES: PackageTemplate[] = [
  {
    id: "SOT-23", name: "SOT-23", family: "ic",
    pinArrangement: "dual", defaultPinCount: 3,
    bodyLengthMm: 2.9, bodyWidthMm: 1.3,
    padLengthMm: 0.6, padWidthMm: 0.7,
    pitchMm: 0.95, padSpacingMm: 2.2,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "SOT-223", name: "SOT-223", family: "ic",
    pinArrangement: "dual", defaultPinCount: 4,
    bodyLengthMm: 6.5, bodyWidthMm: 3.5,
    padLengthMm: 0.9, padWidthMm: 0.7,
    pitchMm: 2.3, padSpacingMm: 6.2,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "SOD-123", name: "SOD-123", family: "ic",
    pinArrangement: "dual", defaultPinCount: 2,
    bodyLengthMm: 2.68, bodyWidthMm: 1.17,
    padLengthMm: 0.6, padWidthMm: 0.9,
    pitchMm: 0, padSpacingMm: 2.4,
    silkMarginMm: 0.1, courtyardMarginMm: 0.2
  },
  {
    id: "SOP-8", name: "SOP-8 (SOIC-8)", family: "ic",
    pinArrangement: "dual", defaultPinCount: 8,
    bodyLengthMm: 4.9, bodyWidthMm: 3.9,
    padLengthMm: 1.2, padWidthMm: 0.6,
    pitchMm: 1.27, padSpacingMm: 5.4,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "SOP-16", name: "SOP-16 (SOIC-16)", family: "ic",
    pinArrangement: "dual", defaultPinCount: 16,
    bodyLengthMm: 9.9, bodyWidthMm: 3.9,
    padLengthMm: 1.2, padWidthMm: 0.6,
    pitchMm: 1.27, padSpacingMm: 5.4,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "SSOP-8", name: "SSOP-8", family: "ic",
    pinArrangement: "dual", defaultPinCount: 8,
    bodyLengthMm: 4.4, bodyWidthMm: 3.0,
    padLengthMm: 1.0, padWidthMm: 0.4,
    pitchMm: 0.65, padSpacingMm: 4.4,
    silkMarginMm: 0.15, courtyardMarginMm: 0.2
  },
  {
    id: "TSSOP-8", name: "TSSOP-8", family: "ic",
    pinArrangement: "dual", defaultPinCount: 8,
    bodyLengthMm: 3.0, bodyWidthMm: 4.4,
    padLengthMm: 1.0, padWidthMm: 0.3,
    pitchMm: 0.65, padSpacingMm: 5.7,
    silkMarginMm: 0.1, courtyardMarginMm: 0.2
  },
  {
    id: "TSSOP-20", name: "TSSOP-20", family: "ic",
    pinArrangement: "dual", defaultPinCount: 20,
    bodyLengthMm: 6.5, bodyWidthMm: 4.4,
    padLengthMm: 1.0, padWidthMm: 0.3,
    pitchMm: 0.65, padSpacingMm: 5.7,
    silkMarginMm: 0.1, courtyardMarginMm: 0.2
  },
  {
    id: "LQFP-48", name: "LQFP-48", family: "ic",
    pinArrangement: "quad", defaultPinCount: 48,
    bodyLengthMm: 7.0, bodyWidthMm: 7.0,
    padLengthMm: 1.5, padWidthMm: 0.3,
    pitchMm: 0.5, padSpacingMm: 8.4,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "LQFP-64", name: "LQFP-64", family: "ic",
    pinArrangement: "quad", defaultPinCount: 64,
    bodyLengthMm: 10.0, bodyWidthMm: 10.0,
    padLengthMm: 1.5, padWidthMm: 0.3,
    pitchMm: 0.5, padSpacingMm: 11.4,
    silkMarginMm: 0.15, courtyardMarginMm: 0.25
  },
  {
    id: "QFN-16", name: "QFN-16", family: "ic",
    pinArrangement: "quad", defaultPinCount: 16,
    bodyLengthMm: 3.0, bodyWidthMm: 3.0,
    padLengthMm: 0.7, padWidthMm: 0.25,
    pitchMm: 0.5, padSpacingMm: 2.8,
    silkMarginMm: 0.1, courtyardMarginMm: 0.2,
    hasExposedPad: true, exposedPadLengthMm: 1.7, exposedPadWidthMm: 1.7
  },
  {
    id: "QFN-32", name: "QFN-32", family: "ic",
    pinArrangement: "quad", defaultPinCount: 32,
    bodyLengthMm: 5.0, bodyWidthMm: 5.0,
    padLengthMm: 0.7, padWidthMm: 0.25,
    pitchMm: 0.5, padSpacingMm: 4.8,
    silkMarginMm: 0.1, courtyardMarginMm: 0.2,
    hasExposedPad: true, exposedPadLengthMm: 3.25, exposedPadWidthMm: 3.25
  },
  {
    id: "DFN-8", name: "DFN-8", family: "ic",
    pinArrangement: "dual", defaultPinCount: 8,
    bodyLengthMm: 3.0, bodyWidthMm: 3.0,
    padLengthMm: 0.7, padWidthMm: 0.3,
    pitchMm: 0.5, padSpacingMm: 2.8,
    silkMarginMm: 0.1, courtyardMarginMm: 0.2,
    hasExposedPad: true, exposedPadLengthMm: 1.65, exposedPadWidthMm: 2.38
  },
  {
    id: "BGA-256", name: "BGA-256 (1.0mm pitch)", family: "ic",
    pinArrangement: "grid", defaultPinCount: 256,
    bodyLengthMm: 17.0, bodyWidthMm: 17.0,
    padLengthMm: 0.5, padWidthMm: 0.5,
    pitchMm: 1.0, padSpacingMm: 15.0,
    silkMarginMm: 0.2, courtyardMarginMm: 0.3
  }
];

export const ALL_TEMPLATES: PackageTemplate[] = [...PASSIVE_TEMPLATES, ...IC_TEMPLATES];

const TEMPLATE_ALIASES: Record<string, string[]> = {
  "0201": ["0201", "0603metric"],
  "0402": ["0402", "1005metric"],
  "0603": ["0603", "1608metric"],
  "0805": ["0805", "2012metric"],
  "1206": ["1206", "3216metric"],
  "1210": ["1210", "3225metric"],
  "2010": ["2010", "5025metric"],
  "2512": ["2512", "6332metric"],
  "SOT-23": ["sot23", "sot-23"],
  "SOT-223": ["sot223", "sot-223"],
  "SOD-123": ["sod123", "sod-123"],
  "SOP-8": ["sop8", "sop-8", "soic8", "soic-8", "so8", "so-8"],
  "SOP-16": ["sop16", "sop-16", "soic16", "soic-16", "so16", "so-16"],
  "SSOP-8": ["ssop8", "ssop-8"],
  "TSSOP-8": ["tssop8", "tssop-8", "msop8", "msop-8"],
  "TSSOP-20": ["tssop20", "tssop-20"],
  "LQFP-48": ["lqfp48", "lqfp-48", "qfp48", "qfp-48", "tqfp48", "tqfp-48"],
  "LQFP-64": ["lqfp64", "lqfp-64", "qfp64", "qfp-64", "tqfp64", "tqfp-64"],
  "QFN-16": ["qfn16", "qfn-16", "vqfn16", "vqfn-16", "mlf16", "mlf-16"],
  "QFN-32": ["qfn32", "qfn-32", "vqfn32", "vqfn-32", "mlf32", "mlf-32"],
  "DFN-8": ["dfn8", "dfn-8", "son8", "son-8"],
  "BGA-256": ["bga256", "bga-256"]
};

function normalizePackageTemplateKey(value: string): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

export function findTemplate(id: string): PackageTemplate | undefined {
  return ALL_TEMPLATES.find((t) => t.id === id);
}

export function findTemplateByPackageHint(
  packageHint: string,
  pinCount?: number
): PackageTemplate | undefined {
  const normalizedHint = normalizePackageTemplateKey(packageHint);
  if (!normalizedHint) {
    return undefined;
  }

  const candidates = ALL_TEMPLATES.filter((template) =>
    pinCount === undefined ? true : template.defaultPinCount === pinCount
  );

  const directMatch = candidates.find((template) =>
    [template.id, template.name].some(
      (value) => normalizePackageTemplateKey(value) === normalizedHint
    )
  );
  if (directMatch) {
    return directMatch;
  }

  const aliasMatch = candidates.find((template) =>
    (TEMPLATE_ALIASES[template.id] || []).some(
      (alias) => normalizePackageTemplateKey(alias) === normalizedHint
    )
  );
  if (aliasMatch) {
    return aliasMatch;
  }

  return candidates.find((template) => {
    const aliases = TEMPLATE_ALIASES[template.id] || [];
    return [template.id, template.name, ...aliases].some((value) =>
      normalizedHint.includes(normalizePackageTemplateKey(value))
    );
  });
}
