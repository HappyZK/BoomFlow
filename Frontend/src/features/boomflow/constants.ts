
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

export const SKILL_TOOL_ITEMS: SkillToolItem[] = [
  {
    id: "silk",
    title: "Silk Import Tool",
    description: "Text to BMP or direct BMP import.",
    tags: ["import", "graphics"],
    category: "allegro",
    icon: { lucide: "Stamp", hugeicons: "StampIcon", remixicon: "RiInkBottleLine" }
  },
  {
    id: "calculator",
    title: "Calculator",
    description: "Quick PCB-related calculations.",
    tags: ["utility"],
    category: "allegro",
    icon: { lucide: "Calculator", hugeicons: "Calculator01Icon", remixicon: "RiCalculatorLine" }
  },
  {
    id: "export-symbol",
    title: "Export Symbol",
    description: "Export symbols from Allegro.",
    tags: ["import", "management"],
    category: "allegro",
    icon: { lucide: "FileOutput", hugeicons: "FileUploadIcon", remixicon: "RiFileTransferLine" }
  },
  {
    id: "auto-via",
    title: "Auto Via",
    description: "Automatically place vias on nets.",
    tags: ["automation"],
    category: "allegro",
    icon: { lucide: "Route", hugeicons: "Route02Icon", remixicon: "RiRouteLine" }
  },
  {
    id: "add-dyn-shape",
    title: "Add Dynamic Shape",
    description: "Add dynamic copper shapes.",
    tags: ["automation", "graphics"],
    category: "allegro",
    icon: { lucide: "Shapes", hugeicons: "ShapesIcon", remixicon: "RiShapesLine" }
  },
  {
    id: "create-pad",
    title: "Create Pad",
    description: "Create custom pad definitions.",
    tags: ["management"],
    category: "allegro",
    icon: { lucide: "Package", hugeicons: "PackageIcon", remixicon: "RiInboxArchiveLine" }
  },
  {
    id: "library-creator",
    title: "Library Creator",
    description: "Create schematic symbols and PCB footprints from parameters.",
    tags: ["management", "schematic"],
    category: "allegro",
    icon: { lucide: "CircuitBoard", hugeicons: "ChipIcon", remixicon: "RiCpuLine" }
  },
  {
    id: "capture-bom",
    title: "Capture BOM",
    description: "Read and export BOM from OrCAD Capture bridge.",
    tags: ["schematic", "management"],
    category: "capture",
    icon: { lucide: "ReceiptText", hugeicons: "Invoice01Icon", remixicon: "RiReceiptLine" }
  },
  {
    id: "component-library",
    title: "Component Library",
    description: "Search and place components from the shared library.",
    tags: ["schematic", "management", "import"],
    category: "capture",
    icon: { lucide: "LibraryBig", hugeicons: "Book01Icon", remixicon: "RiBookShelfLine" }
  },
  {
    id: "capture-reannotate",
    title: "Capture Reannotate",
    description: "Re-annotate reference designators by schematic page.",
    tags: ["schematic", "automation"],
    category: "capture",
    icon: { lucide: "SquarePen", hugeicons: "Edit02Icon", remixicon: "RiEditBoxLine" }
  },
  {
    id: "capture-offpage",
    title: "Capture Off-Page",
    description: "Preview and add off-page connectors for named nets.",
    tags: ["schematic", "automation"],
    category: "capture",
    icon: { lucide: "Workflow", hugeicons: "WorkflowCircle01Icon", remixicon: "RiNodeTree" }
  }
];

export const HOME_TOOL_FILTER_ITEMS: HomeToolFilterItem[] = [
  {
    id: "import",
    label: "Import",
    icon: { lucide: "FolderOpen", hugeicons: "FolderOpenIcon", remixicon: "RiFolderOpenLine" }
  },
  {
    id: "graphics",
    label: "Graphics",
    icon: { lucide: "ImageIcon", hugeicons: "Image01Icon", remixicon: "RiImageLine" }
  },
  {
    id: "automation",
    label: "Automation",
    icon: { lucide: "Terminal", hugeicons: "ComputerTerminal01Icon", remixicon: "RiTerminalBoxLine" }
  },
  {
    id: "management",
    label: "Management",
    icon: { lucide: "BookmarkIcon", hugeicons: "Bookmark01Icon", remixicon: "RiBookmarkLine" }
  },
  {
    id: "schematic",
    label: "Schematic",
    icon: { lucide: "FileText", hugeicons: "File01Icon", remixicon: "RiFileTextLine" }
  }
];
