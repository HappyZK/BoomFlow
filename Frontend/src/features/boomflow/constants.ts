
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
  {
    id: "library-creator",
    title: "1-Click Library (LCSC)",
    titleKey: "constants:tools.libraryCreator.title",
    description: "Search LCSC parts to generate .olb, Allegro footprints & 3D STEP.",
    descriptionKey: "constants:tools.libraryCreator.description",
    tags: ["management", "schematic", "import"],
    category: "allegro",
    categories: ["capture", "allegro"],
    icon: { lucide: "CircuitBoard", hugeicons: "ChipIcon", remixicon: "RiCpuLine" }
  },
  {
    id: "silk",
    title: "Silk Import Tool",
    titleKey: "constants:tools.silk.title",
    description: "Text to BMP or direct BMP import.",
    descriptionKey: "constants:tools.silk.description",
    tags: ["import", "graphics"],
    category: "allegro",
    icon: { lucide: "Stamp", hugeicons: "StampIcon", remixicon: "RiInkBottleLine" }
  },
  {
    id: "calculator",
    title: "Calculator",
    titleKey: "constants:tools.calculator.title",
    description: "Quick PCB-related calculations.",
    descriptionKey: "constants:tools.calculator.description",
    tags: ["utility"],
    category: "allegro",
    icon: { lucide: "Calculator", hugeicons: "Calculator01Icon", remixicon: "RiCalculatorLine" }
  },
  {
    id: "export-symbol",
    title: "Export Symbol",
    titleKey: "constants:tools.exportSymbol.title",
    description: "Export symbols from Allegro.",
    descriptionKey: "constants:tools.exportSymbol.description",
    tags: ["import", "management"],
    category: "allegro",
    icon: { lucide: "FileOutput", hugeicons: "FileUploadIcon", remixicon: "RiFileTransferLine" }
  },
  {
    id: "auto-via",
    title: "Auto Via",
    titleKey: "constants:tools.autoVia.title",
    description: "Automatically place vias on nets.",
    descriptionKey: "constants:tools.autoVia.description",
    tags: ["automation"],
    category: "allegro",
    icon: { lucide: "Route", hugeicons: "Route02Icon", remixicon: "RiRouteLine" }
  },
  {
    id: "quick-grids",
    title: "Quick Grids",
    titleKey: "constants:tools.quickGrids.title",
    description: "Quickly switch the working grid.",
    descriptionKey: "constants:tools.quickGrids.description",
    tags: ["utility"],
    category: "allegro",
    icon: { lucide: "Grid3x3", hugeicons: "GridIcon", remixicon: "RiGridLine" }
  },
  {
    id: "quick-export",
    title: "Quick Export",
    titleKey: "constants:tools.quickExport.title",
    description: "Batch export Gerber, NC drill, assembly, SMT, PDF, DXF and IPC outputs.",
    descriptionKey: "constants:tools.quickExport.description",
    tags: ["export", "manufacturing"],
    category: "allegro",
    icon: { lucide: "FileDown", hugeicons: "FileExportIcon", remixicon: "RiFileDownloadLine" }
  },
  {
    id: "add-dyn-shape",
    title: "Add Dynamic Shape",
    titleKey: "constants:tools.addDynShape.title",
    description: "Add dynamic copper shapes.",
    descriptionKey: "constants:tools.addDynShape.description",
    tags: ["automation", "graphics"],
    category: "allegro",
    icon: { lucide: "Shapes", hugeicons: "ShapesIcon", remixicon: "RiShapesLine" }
  },
  {
    id: "create-pad",
    title: "Create Pad",
    titleKey: "constants:tools.createPad.title",
    description: "Create custom pad definitions.",
    descriptionKey: "constants:tools.createPad.description",
    tags: ["management"],
    category: "allegro",
    icon: { lucide: "Package", hugeicons: "PackageIcon", remixicon: "RiInboxArchiveLine" }
  },
  {
    id: "capture-bom",
    title: "Capture BOM",
    titleKey: "constants:tools.captureBom.title",
    description: "Read and export BOM from OrCAD Capture bridge.",
    descriptionKey: "constants:tools.captureBom.description",
    tags: ["schematic", "management"],
    category: "capture",
    icon: { lucide: "ReceiptText", hugeicons: "Invoice01Icon", remixicon: "RiReceiptLine" }
  },
  {
    id: "capture-reannotate",
    title: "Capture Reannotate",
    titleKey: "constants:tools.captureReannotate.title",
    description: "Re-annotate reference designators by schematic page.",
    descriptionKey: "constants:tools.captureReannotate.description",
    tags: ["schematic", "automation"],
    category: "capture",
    icon: { lucide: "SquarePen", hugeicons: "Edit02Icon", remixicon: "RiEditBoxLine" }
  },
  {
    id: "capture-offpage",
    title: "Capture Off-Page",
    titleKey: "constants:tools.captureOffpage.title",
    description: "Add Off-Page connectors or wire + net labels for selected nets.",
    descriptionKey: "constants:tools.captureOffpage.description",
    tags: ["schematic", "automation"],
    category: "capture",
    icon: { lucide: "Workflow", hugeicons: "WorkflowCircle01Icon", remixicon: "RiNodeTree" }
  },
  {
    id: "capture-part-annotation",
    title: "Capture DNP / NC",
    titleKey: "constants:tools.capturePartAnnotation.title",
    description: "Mark selected parts as DNP or NC with BOM properties and display props.",
    descriptionKey: "constants:tools.capturePartAnnotation.description",
    tags: ["schematic", "automation"],
    category: "capture",
    icon: { lucide: "BadgeMinus", hugeicons: "UnavailableIcon", remixicon: "RiProhibitedLine" }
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
