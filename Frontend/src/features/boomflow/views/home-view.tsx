import { memo, useMemo, useRef, useState, useEffect, useCallback, type MouseEvent } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import {
  SKILL_TOOL_ITEMS
} from "@/features/boomflow/constants";
import type {
  SkillToolCategory,
  SkillToolItem
} from "@/features/boomflow/types";
import { useAppStore } from "@/features/boomflow/store";
import { buildToolRoutePath } from "@/features/boomflow/router";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
  ItemMedia,
  ItemActions,
  ItemGroup,
} from "@/components/ui/item"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger
} from "@/components/ui/tabs";

const MAINTENANCE_TOOL_IDS = new Set(["add-dyn-shape"]);
const NEW_TOOL_IDS = new Set(["library-creator"]);
const HIDDEN_TOOL_IDS = new Set(["component-library"]);

/*
Temporarily disabled home tag filters. Original imports kept here for quick restore:
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { HOME_TOOL_FILTER_ITEMS } from "@/features/boomflow/constants";
import type { HomeToolFilterItem } from "@/features/boomflow/types";
*/

export const HomeView = memo(function HomeView() {
  const { t } = useTranslation(["home", "constants"]);
  const busy = useAppStore((s) => s.busy);

  const [homeSearchKeyword, setHomeSearchKeyword] = useState("");
  // const [homeActiveFilters, setHomeActiveFilters] = useState<HomeToolFilterItem["id"][]>([]);
  const homeSearchInputRef = useRef<HTMLInputElement | null>(null);
  const isInteractionLocked = busy;

  const normalizedHomeSearchKeyword = homeSearchKeyword.trim().toLowerCase();

  const filterTools = useCallback(
    (tools: SkillToolItem[]) => {
      return tools.filter((tool) => {
        if (HIDDEN_TOOL_IDS.has(tool.id)) {
          return false;
        }
        const tags = Array.isArray(tool.tags) ? tool.tags : [];
        const translatedTitle = tool.titleKey ? t(tool.titleKey) : tool.title;
        const translatedDesc = tool.descriptionKey ? t(tool.descriptionKey) : tool.description;
        const searchable = `${tool.title} ${tool.description} ${translatedTitle} ${translatedDesc} ${tags.join(" ")}`.toLowerCase();
        /*
        const matchesSearch =
          !normalizedHomeSearchKeyword || searchable.includes(normalizedHomeSearchKeyword);
        const matchesFilter =
          homeActiveFilters.length === 0 ||
          homeActiveFilters.some((filterId) => tags.includes(filterId));
        return matchesSearch && matchesFilter;
        */
        return !normalizedHomeSearchKeyword || searchable.includes(normalizedHomeSearchKeyword);
      });
    },
    // [homeActiveFilters, normalizedHomeSearchKeyword]
    [normalizedHomeSearchKeyword, t]
  );

  const captureTools = useMemo(
    () =>
      filterTools(
        SKILL_TOOL_ITEMS.filter((item) =>
          item.categories ? item.categories.includes("capture") : item.category === "capture"
        )
      ),
    [filterTools]
  );

  const allegroTools = useMemo(
    () =>
      filterTools(
        SKILL_TOOL_ITEMS.filter((item) =>
          item.categories ? item.categories.includes("allegro") : item.category === "allegro"
        )
      ),
    [filterTools]
  );

  /*
  const handleHomeFilterToggle = useCallback((filterId: HomeToolFilterItem["id"], pressed: boolean) => {
    setHomeActiveFilters((previous) => {
      if (pressed) {
        if (previous.includes(filterId)) {
          return previous;
        }
        return [...previous, filterId];
      }
      return previous.filter((item) => item !== filterId);
    });
  }, []);
  */

  const handleToolLinkClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>, toolId: SkillToolItem["id"]) => {
      if (!isInteractionLocked && !MAINTENANCE_TOOL_IDS.has(toolId)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    },
    [isInteractionLocked]
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const isSearchShortcut =
        (event.metaKey || event.ctrlKey) && String(event.key || "").toLowerCase() === "k";
      if (!isSearchShortcut) {
        return;
      }
      event.preventDefault();
      homeSearchInputRef.current?.focus();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <InputGroup>
          <InputGroupInput
            ref={homeSearchInputRef}
            placeholder={t("searchTools")}
            value={homeSearchKeyword}
            onChange={(event) => setHomeSearchKeyword(event.target.value)}
            disabled={isInteractionLocked}
          />
          <InputGroupAddon>
            <IconPlaceholder lucide="SearchIcon" hugeicons="Search01Icon" remixicon="RiSearchLine" />
          </InputGroupAddon>
          <InputGroupAddon align="inline-end">
            <Kbd>Ctrl+K</Kbd>
          </InputGroupAddon>
        </InputGroup>
        {/*
        暂时注释掉首页标签筛选，后续如果要恢复：
        1. 恢复 HOME_TOOL_FILTER_ITEMS / Toggle / Button / HomeToolFilterItem 的导入
        2. 恢复 homeActiveFilters 状态与 handleHomeFilterToggle
        3. 在 filterTools 中恢复 matchesFilter 判断
        4. 放开下面这段筛选按钮 JSX

        <div className="flex flex-wrap items-center gap-2">
          {HOME_TOOL_FILTER_ITEMS.map((filterItem) => {
            const pressed = homeActiveFilters.includes(filterItem.id);
            return (
              <Toggle
                key={filterItem.id}
                aria-label={`Toggle ${filterItem.label} filter`}
                size="sm"
                variant="outline"
                pressed={pressed}
                onPressedChange={(next) => handleHomeFilterToggle(filterItem.id, next)}
                disabled={isInteractionLocked}
              >
                <IconPlaceholder {...filterItem.icon} />
                {filterItem.label}
              </Toggle>
            );
          })}
          {homeSearchKeyword.trim() || homeActiveFilters.length ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setHomeSearchKeyword("");
                setHomeActiveFilters([]);
              }}
              disabled={isInteractionLocked}
            >
              Reset
            </Button>
          ) : null}
        </div>
        */}
      </div>

      <Tabs defaultValue="capture">
        <TabsList>
          <TabsTrigger value="capture">
            <IconPlaceholder
              lucide="CodeIcon"
              hugeicons="CodeIcon"
              remixicon="RiFileImageLine"
            />
            Capture
          </TabsTrigger>
          <TabsTrigger value="allegro">
            <IconPlaceholder
              lucide="AppWindowIcon"
              hugeicons="CursorInWindowIcon"
              remixicon="RiFileTextLine"
            />
            Allegro
          </TabsTrigger>
        </TabsList>

        {(["capture", "allegro"] as SkillToolCategory[]).map((cat) => {
          const tools = cat === "capture" ? captureTools : allegroTools;
          return (
            <TabsContent key={cat} value={cat}>
              <ItemGroup className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {tools.length ? (
                  tools.map((tool) => {
                    const isMaintenanceTool = MAINTENANCE_TOOL_IDS.has(tool.id);
                    const isNewTool = NEW_TOOL_IDS.has(tool.id);
                    const isToolDisabled = isInteractionLocked || isMaintenanceTool;

                    return (
                      <div key={tool.id} className="h-full w-full" role="listitem">
                        <Item variant="outline" asChild>
                          <Link
                            to={buildToolRoutePath(tool.id)}
                            className={
                              isInteractionLocked
                                ? "cursor-not-allowed opacity-60"
                                : isMaintenanceTool
                                  ? "cursor-not-allowed"
                                  : undefined
                            }
                            onClick={(event) => handleToolLinkClick(event, tool.id)}
                            aria-disabled={isToolDisabled}
                            tabIndex={isToolDisabled ? -1 : undefined}
                          >
                            <ItemMedia
                              variant="icon"
                            >
                              <IconPlaceholder
                                {...tool.icon}
                                aria-hidden="true"
                              />
                            </ItemMedia>
                            <ItemContent>
                              <ItemTitle className="line-clamp-1">
                                {tool.titleKey ? t(tool.titleKey) : tool.title}
                              </ItemTitle>
                              <ItemDescription className="line-clamp-1">
                                {tool.descriptionKey ? t(tool.descriptionKey) : tool.description}
                              </ItemDescription>
                            </ItemContent>
                            <ItemActions>
                              {isMaintenanceTool ? (
                                <Badge variant="secondary">
                                  {t("maintenanceBadge")}
                                </Badge>
                              ) : isNewTool ? (
                                <Badge variant="default" className="h-5 px-1.5 text-[10px] font-medium">
                                  New
                                </Badge>
                              ) : null}
                              <IconPlaceholder className="size-4" lucide="SearchIcon" hugeicons="ArrowRight01Icon" remixicon="RiArrowRightSLine" />
                            </ItemActions>
                          </Link>
                        </Item>
                      </div>
                    );
                  })
                ) : (
                  <div className="col-span-full py-8 text-center text-muted-foreground">
                    <p className="text-lg font-semibold">{t("noToolsFound")}</p>
                    <p className="text-sm">{t("tryAdjustingSearch")}</p>
                  </div>
                )}
                {!normalizedHomeSearchKeyword ? (
                  <div className="h-full w-full" role="listitem">
                    <Item variant="outline">
                      <ItemMedia variant="icon">
                        <IconPlaceholder className="text-muted-foreground" lucide="EllipsisIcon" hugeicons="MoreHorizontalIcon" remixicon="RiMoreLine" aria-hidden="true" />
                      </ItemMedia>
                      <ItemContent>
                        <ItemTitle className="text-muted-foreground">
                          {t("moreComingSoon")}
                        </ItemTitle>
                        <ItemDescription className="line-clamp-1">
                          {t("moreComingSoonDesc")}
                        </ItemDescription>
                      </ItemContent>
                    </Item>
                  </div>
                ) : null}
              </ItemGroup>
            </TabsContent>
          );
        })}
      </Tabs>
    </div>
  );
});

HomeView.displayName = "HomeView";
