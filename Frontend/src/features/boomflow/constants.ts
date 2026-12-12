
import type {
  FontStyleToggle,
  HomeToolFilterItem,
  SkillToolItem
} from "@/features/boomflow/types";

export const FONT_STYLE_TOGGLE_ORDER: FontStyleToggle[] = [
  "bold",
  "italic",
  "underline"
];

export const DEFAULT_FONT_FAMILY_OPTIONS: string[] = [
  "Arial",
  "Calibri",
  "Cambria",
  "Candara",
  "Consolas",
  "Courier New",
  "Segoe UI",
  "Tahoma",
  "Times New Roman",
  "Trebuchet MS",
  "Verdana",
  "Microsoft YaHei",
  "SimSun",
  "SimHei",
  "KaiTi",
  "FangSong"
];

export const LAYER_CLASS_OPTIONS: string[] = [
  "BOARD GEOMETRY",
  "PACKAGE GEOMETRY",
  "SILKSCREEN"
];

export const LAYER_SUBCLASS_OPTIONS: string[] = [
  "DIMENSION",
  "TOP",
  "BOTTOM",
  "SOLDERMASK_TOP",
  "SOLDERMASK_BOTTOM",
  "SILKSCREEN_TOP",
  "SILKSCREEN_BOTTOM"
];

export const COMPACT_WINDOW_WIDTH = 400;

export const BRIDGE_STATUS_REFRESH_MS = 30_000;
export const BRIDGE_STATUS_REFRESH_FAST_MS = 3_000;
export const BRIDGE_STATUS_REFRESH_IDLE_MS = 15_000;

/**
 * Official 6-style shadcn radius tokens matching Frontend/src/styles/style-*.css
 * (vega / nova / lyra / maia / mira / luma) for bordered sub-panels, items & controls.
 */
export const SHADCN_PANEL_RADIUS =
  "rounded-lg style-vega:rounded-lg style-nova:rounded-lg style-lyra:rounded-none style-maia:rounded-2xl style-mira:rounded-lg style-luma:rounded-2xl";
export const SHADCN_ITEM_RADIUS =
  "rounded-md style-vega:rounded-md style-nova:rounded-lg style-lyra:rounded-none style-maia:rounded-2xl style-mira:rounded-md style-luma:rounded-2xl";
export const SHADCN_CONTROL_RADIUS =
  "rounded-md style-vega:rounded-md style-nova:rounded-lg style-lyra:rounded-none style-maia:rounded-xl style-mira:rounded-md style-luma:rounded-xl";

export const SKILL_TOOL_ITEMS: SkillToolItem[] = [
  // 1. Library & Preparation
  {
    id: "library-creator",
    title: "1-Click Library (LCSC)",
    titleKey: "constants:tools.libraryCreator.title",
    keyword: ".olb · Footprints · 3D",
    keywordKey: "constants:tools.libraryCreator.keyword",
    description: "Search LCSC parts to generate .olb, Allegro footprints & 3D STEP.",
    descriptionKey: "constants:tools.libraryCreator.description",
    tags: ["management", "schematic", "import"],
    category: "allegro",
    categories: ["capture", "allegro"],
    icon: { lucide: "CircuitBoard", hugeicons: "ChipIcon", remixicon: "RiCpuLine" }
  },
  {
    id: "footprint-hub",
    title: "Footprint Workbench",
    titleKey: "constants:tools.footprintHub.title",
    keyword: "Browse · Diff · Audit",
    keywordKey: "constants:tools.footprintHub.keyword",
    description: "Browse local .dra/.psm thumbnails by pin count & pitch, overlay datasheet screenshots, visual diff two footprints, audit health issues, batch normalize, and light-edit .dra files.",
    descriptionKey: "constants:tools.footprintHub.description",
    tags: ["management", "graphics", "automation"],
    category: "allegro",
    icon: { lucide: "LayoutGrid", hugeicons: "GridViewIcon", remixicon: "RiLayoutGridLine" }
  },
  {
    id: "lib-path",
    title: "Library Paths",
    titleKey: "constants:tools.libPath.title",
    keyword: "psm · pad · step",
    keywordKey: "constants:tools.libPath.keyword",
    description: "Manage Allegro psmpath, padpath, steppath & devpath with priority ordering, missing-dir detection, and session/env modes.",
    descriptionKey: "constants:tools.libPath.description",
    tags: ["management"],
    category: "allegro",
    icon: { lucide: "FolderCog", hugeicons: "FolderManagementIcon", remixicon: "RiFolderSettingsLine" }
  },
  {
    id: "env-shortcut",
    title: "ENV Shortcuts",
    titleKey: "constants:tools.envShortcut.title",
    keyword: "funckey · alias · env",
    keywordKey: "constants:tools.envShortcut.keyword",
    description: "Read your active Allegro pcbenv/env shortcuts (funckey & alias), record keys, detect conflicts, and apply changes live without restarting Allegro.",
    descriptionKey: "constants:tools.envShortcut.description",
    tags: ["management", "utility"],
    category: "allegro",
    icon: { lucide: "Keyboard", hugeicons: "KeyboardIcon", remixicon: "RiKeyboardBoxLine" }
  },
  // 2. Board Setup & Calculation
  {
    id: "color-preset",
    title: "PCB Color Tool",
    titleKey: "constants:tools.colorPreset.title",
    keyword: "AD · PADS · KiCad",
    keywordKey: "constants:tools.colorPreset.keyword",
    description: "One-click KiCad / AD / PADS / custom 192-color PCB themes with GND highlighting, transparency, board capture and rollback.",
    descriptionKey: "constants:tools.colorPreset.description",
    tags: ["graphics", "utility"],
    category: "allegro",
    icon: { lucide: "Palette", hugeicons: "PaintBoardIcon", remixicon: "RiPaletteLine" }
  },
  {
    id: "quick-grids",
    title: "Quick Grids",
    titleKey: "constants:tools.quickGrids.title",
    keyword: "mil / mm Presets",
    keywordKey: "constants:tools.quickGrids.keyword",
    description: "Quickly switch the working grid.",
    descriptionKey: "constants:tools.quickGrids.description",
    tags: ["utility"],
    category: "allegro",
    icon: { lucide: "Grid3x3", hugeicons: "GridIcon", remixicon: "RiGridLine" }
  },
  {
    id: "calculator",
    title: "Calculator",
    titleKey: "constants:tools.calculator.title",
    keyword: "Trace · Via Math",
    keywordKey: "constants:tools.calculator.keyword",
    description: "Quick PCB-related calculations.",
    descriptionKey: "constants:tools.calculator.description",
    tags: ["utility"],
    category: "allegro",
    icon: { lucide: "Calculator", hugeicons: "Calculator01Icon", remixicon: "RiCalculatorLine" }
  },
  // 3. Routing, Vias & Copper
  {
    id: "diff-via-keepout",
    title: "Diff Via Keepout",
    titleKey: "constants:tools.diffViaKeepout.title",
    keyword: "Anti-Pad · Batch",
    keywordKey: "constants:tools.diffViaKeepout.keyword",
    description: "Create rounded anti-pad route keepouts for differential vias (click or board-wide batch).",
    descriptionKey: "constants:tools.diffViaKeepout.description",
    tags: ["automation"],
    category: "allegro",
    icon: { lucide: "Layers", hugeicons: "Layers01Icon", remixicon: "RiStackLine" }
  },
  {
    id: "pad-corner-void",
    title: "Pad Corner Void",
    titleKey: "constants:tools.padCornerVoid.title",
    keyword: "Corner Cutout · Pick",
    keywordKey: "constants:tools.padCornerVoid.keyword",
    description: "Cut rounded rectangular voids or keepouts at the 4 corners of clicked or box-selected component pads (default 10×10 mil, R2.5 mil).",
    descriptionKey: "constants:tools.padCornerVoid.description",
    tags: ["automation"],
    category: "allegro",
    icon: { lucide: "Crop", hugeicons: "CropIcon", remixicon: "RiCropLine" }
  },
  // 4. Silkscreen & Finishing
  {
    id: "silk",
    title: "Silk Import Tool",
    titleKey: "constants:tools.silk.title",
    keyword: "Text · SVG · Marks",
    keywordKey: "constants:tools.silk.keyword",
    description: "Text to BMP or direct BMP import.",
    descriptionKey: "constants:tools.silk.description",
    tags: ["import", "graphics"],
    category: "allegro",
    icon: { lucide: "Stamp", hugeicons: "StampIcon", remixicon: "RiInkBottleLine" }
  },
  // 5. Manufacturing Output
  {
    id: "quick-export",
    title: "1-Click Gerber Export",
    titleKey: "constants:tools.quickExport.title",
    keyword: "Gerber · Drill · SMT",
    keywordKey: "constants:tools.quickExport.keyword",
    description: "Batch export Gerber, NC drill, assembly, SMT, PDF, DXF and IPC outputs.",
    descriptionKey: "constants:tools.quickExport.description",
    tags: ["export", "manufacturing"],
    category: "allegro",
    icon: { lucide: "FileDown", hugeicons: "FileExportIcon", remixicon: "RiFileDownloadLine" }
  },
  {
    id: "ibom",
    title: "Interactive BOM (iBOM)",
    titleKey: "constants:tools.ibom.title",
    keyword: "PCB · BOM · HTML",
    keywordKey: "constants:tools.ibom.keyword",
    description: "Export and render Interactive HTML BOM directly from the bridged Allegro board or local .brd directories, with front/back views, net highlighting, assembly checklist, and standalone HTML export.",
    descriptionKey: "constants:tools.ibom.description",
    tags: ["export", "manufacturing", "graphics"],
    category: "allegro",
    icon: { lucide: "Map", hugeicons: "MapsIcon", remixicon: "RiMap2Line" }
  },
  {
    id: "pcb-diff",
    title: "PCB Diff Tool",
    titleKey: "constants:tools.pcbDiff.title",
    keyword: "All Layers · XOR · Report",
    keywordKey: "constants:tools.pcbDiff.keyword",
    description: "Compare two Allegro PCB designs across all outer & inner copper layers, silkscreen, soldermask, components, and nets with pixel-exact XOR overlay, swipe curtain, blink, side-by-side sync, and offline HTML report export.",
    descriptionKey: "constants:tools.pcbDiff.description",
    tags: ["management", "graphics", "manufacturing"],
    category: "allegro",
    icon: { lucide: "GitCompareArrows", hugeicons: "GitCompareIcon", remixicon: "RiGitBranchLine" }
  },
  // 6. Low-Frequency, Maintenance & Extension
  {
    id: "auto-via",
    title: "Auto Via",
    titleKey: "constants:tools.autoVia.title",
    keyword: "Net Via Matrix",
    keywordKey: "constants:tools.autoVia.keyword",
    description: "Automatically place vias on nets.",
    descriptionKey: "constants:tools.autoVia.description",
    tags: ["automation"],
    category: "allegro",
    icon: { lucide: "Route", hugeicons: "Route02Icon", remixicon: "RiRouteLine" }
  },
  {
    id: "export-symbol",
    title: "Export Symbol",
    titleKey: "constants:tools.exportSymbol.title",
    keyword: "Symbols & Pads",
    keywordKey: "constants:tools.exportSymbol.keyword",
    description: "Export symbols from Allegro.",
    descriptionKey: "constants:tools.exportSymbol.description",
    tags: ["import", "management"],
    category: "allegro",
    icon: { lucide: "FileOutput", hugeicons: "FileUploadIcon", remixicon: "RiFileTransferLine" }
  },
  {
    id: "add-dyn-shape",
    title: "Add Dynamic Shape",
    titleKey: "constants:tools.addDynShape.title",
    keyword: "Dynamic Copper",
    keywordKey: "constants:tools.addDynShape.keyword",
    description: "Add dynamic copper shapes.",
    descriptionKey: "constants:tools.addDynShape.description",
    tags: ["automation", "graphics"],
    category: "allegro",
    icon: { lucide: "Shapes", hugeicons: "ShapesIcon", remixicon: "RiShapesLine" }
  },
  {
    id: "custom-skill",
    title: "Custom SKILL Host",
    titleKey: "constants:tools.customSkill.title",
    keyword: ".il UI Host",
    keywordKey: "constants:tools.customSkill.keyword",
    description: "Upload personal .il scripts to render axlForm UI in BoomFlow and execute live in Allegro.",
    descriptionKey: "constants:tools.customSkill.description",
    tags: ["automation", "management", "import"],
    category: "allegro",
    icon: { lucide: "Terminal", hugeicons: "ComputerTerminal01Icon", remixicon: "RiTerminalBoxLine" }
  },
  {
    id: "capture-reannotate",
    title: "RefDes Reannotate",
    titleKey: "constants:tools.captureReannotate.title",
    keyword: "By Schematic Page",
    keywordKey: "constants:tools.captureReannotate.keyword",
    description: "Re-annotate reference designators by schematic page.",
    descriptionKey: "constants:tools.captureReannotate.description",
    tags: ["schematic", "automation"],
    category: "capture",
    icon: { lucide: "SquarePen", hugeicons: "Edit02Icon", remixicon: "RiEditBoxLine" }
  },
  {
    id: "capture-offpage",
    title: "Off-Page",
    titleKey: "constants:tools.captureOffpage.title",
    keyword: "Off-Page · Labels",
    keywordKey: "constants:tools.captureOffpage.keyword",
    description: "Add Off-Page connectors or wire + net labels for selected nets.",
    descriptionKey: "constants:tools.captureOffpage.description",
    tags: ["schematic", "automation"],
    category: "capture",
    icon: { lucide: "Workflow", hugeicons: "WorkflowCircle01Icon", remixicon: "RiNodeTree" }
  },
  {
    id: "capture-part-annotation",
    title: "NC Marker",
    titleKey: "constants:tools.capturePartAnnotation.title",
    keyword: "NC/*** Prefix",
    keywordKey: "constants:tools.capturePartAnnotation.keyword",
    description: "Batch mark or clear NC/*** Value prefixes on selected parts.",
    descriptionKey: "constants:tools.capturePartAnnotation.description",
    tags: ["schematic", "automation"],
    category: "capture",
    icon: { lucide: "BadgeMinus", hugeicons: "UnavailableIcon", remixicon: "RiProhibitedLine" }
  },
  {
    id: "capture-property-manager",
    title: "Property Manager & BOM",
    titleKey: "constants:tools.capturePropertyManager.title",
    keyword: "Edit · Locate · BOM",
    keywordKey: "constants:tools.capturePropertyManager.keyword",
    description: "Batch edit Capture part properties in an Excel-like table, click to locate, and export grouped BOM.",
    descriptionKey: "constants:tools.capturePropertyManager.description",
    tags: ["schematic", "management", "export"],
    category: "capture",
    icon: { lucide: "TableProperties", hugeicons: "Table01Icon", remixicon: "RiTableView" }
  }
];

export const HOME_TOOL_FILTER_ITEMS: HomeToolFilterItem[] = [
  {
    id: "import",
    label: "Import",
    labelKey: "constants:filters.import",
    icon: { lucide: "FolderOpen", hugeicons: "FolderOpenIcon", remixicon: "RiFolderOpenLine" }
  },
  {
    id: "graphics",
    label: "Graphics",
    labelKey: "constants:filters.graphics",
    icon: { lucide: "ImageIcon", hugeicons: "Image01Icon", remixicon: "RiImageLine" }
  },
  {
    id: "automation",
    label: "Automation",
    labelKey: "constants:filters.automation",
    icon: { lucide: "Terminal", hugeicons: "ComputerTerminal01Icon", remixicon: "RiTerminalBoxLine" }
  },
  {
    id: "management",
    label: "Management",
    labelKey: "constants:filters.management",
    icon: { lucide: "BookmarkIcon", hugeicons: "Bookmark01Icon", remixicon: "RiBookmarkLine" }
  },
  {
    id: "export",
    label: "Export",
    labelKey: "constants:filters.export",
    icon: { lucide: "FileDown", hugeicons: "FileExportIcon", remixicon: "RiFileDownloadLine" }
  },
  {
    id: "manufacturing",
    label: "Manufacturing",
    labelKey: "constants:filters.manufacturing",
    icon: { lucide: "Factory", hugeicons: "Factory01Icon", remixicon: "RiFactoryLine" }
  },
  {
    id: "schematic",
    label: "Schematic",
    labelKey: "constants:filters.schematic",
    icon: { lucide: "FileText", hugeicons: "File01Icon", remixicon: "RiFileTextLine" }
  }
];
