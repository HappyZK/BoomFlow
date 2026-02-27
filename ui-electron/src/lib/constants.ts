
import {
  BookmarkIcon,
  FolderOpen,
  Image as ImageIcon,
  Terminal
} from "lucide-react";

export const SKILL_TOOL_ITEMS = [
  {
    id: "silk",
    title: "Silk Import Tool",
    description: "Text to BMP or direct BMP import.",
    tags: ["import", "graphics"]
  },
  {
    id: "calculator",
    title: "Calculator",
    description: "Quick PCB-related calculations.",
    tags: ["utility"]
  },
  {
    id: "autovia",
    title: "Auto Via",
    description: "Automatically place vias by rule.",
    tags: ["automation"]
  },
  {
    id: "create-pad",
    title: "Create Pad",
    description: "Generate pad definitions fast.",
    tags: ["automation"]
  },
  {
    id: "add-dyn-shape",
    title: "Add Dynamic Shape",
    description: "Add and tune dynamic copper shapes.",
    tags: ["automation", "graphics"]
  },
  {
    id: "export-symbol",
    title: "Export Symbol",
    description: "Export symbols for reuse.",
    tags: ["management"]
  },
  {
    id: "logo-import",
    title: "Logo Import",
    description: "Import monochrome logos into board design.",
    tags: ["import", "graphics"]
  },
  {
    id: "package-manager",
    title: "Package Manager",
    description: "Manage SKILL packages and updates.",
    tags: ["management"]
  }
];

export const HOME_TOOL_FILTER_ITEMS = [
  {
    id: "import",
    label: "Import",
    icon: FolderOpen
  },
  {
    id: "graphics",
    label: "Graphics",
    icon: ImageIcon
  },
  {
    id: "automation",
    label: "Automation",
    icon: Terminal
  },
  {
    id: "management",
    label: "Management",
    icon: BookmarkIcon
  }
];
