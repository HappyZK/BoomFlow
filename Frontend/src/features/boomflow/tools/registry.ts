import { TOOL_DEFINITIONS } from "@/features/boomflow/tools/definitions";
import type { ToolDescriptor } from "@/features/boomflow/tools/types";
import type { SkillToolCategory } from "@/features/boomflow/types";

const TOOL_BY_ID = new Map<string, ToolDescriptor>();

for (const tool of TOOL_DEFINITIONS) {
  if (import.meta.env.DEV && TOOL_BY_ID.has(tool.id)) {
    throw new Error(`[ToolRegistry] Duplicate tool id registered: "${tool.id}"`);
  }
  TOOL_BY_ID.set(tool.id, tool);
}

export const TOOL_REGISTRY: readonly ToolDescriptor[] = TOOL_DEFINITIONS;

export function getToolById(toolId: string): ToolDescriptor | null {
  return TOOL_BY_ID.get(toolId) ?? null;
}

export function getToolsByCategory(category: SkillToolCategory): ToolDescriptor[] {
  return TOOL_REGISTRY.filter((tool) =>
    tool.categories ? tool.categories.includes(category) : tool.category === category
  );
}

export function isToolDisabled(toolId: string): boolean {
  return TOOL_BY_ID.get(toolId)?.disabled ?? false;
}

export function preloadTool(toolId: string): void {
  const tool = TOOL_BY_ID.get(toolId);
  if (!tool || tool.disabled) return;
  void tool.loader();
}
