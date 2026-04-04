import { memo, useMemo, useRef, useState, useEffect, useCallback, type MouseEvent } from "react";
import { Link } from "react-router-dom";
import boomGif from "@/assets/boom.gif";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder"
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { Toggle } from "@/components/ui/toggle";
import {
  HOME_TOOL_FILTER_ITEMS,
  SKILL_TOOL_ITEMS
} from "@/features/boomflow/constants";
import type {
  HomeToolFilterItem,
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

export const HomeView = memo(function HomeView() {
  const busy = useAppStore((s) => s.busy);

  const [homeSearchKeyword, setHomeSearchKeyword] = useState("");
  const [homeActiveFilters, setHomeActiveFilters] = useState<HomeToolFilterItem["id"][]>([]);
  const homeSearchInputRef = useRef<HTMLInputElement | null>(null);
  const isInteractionLocked = busy;

  const normalizedHomeSearchKeyword = homeSearchKeyword.trim().toLowerCase();

  const filterTools = useCallback(
    (tools: SkillToolItem[]) => {
      return tools.filter((tool) => {
        const tags = Array.isArray(tool.tags) ? tool.tags : [];
        const searchable = `${tool.title} ${tool.description} ${tags.join(" ")}`.toLowerCase();
        const matchesSearch = !normalizedHomeSearchKeyword || searchable.includes(normalizedHomeSearchKeyword);
        const matchesFilter =
          homeActiveFilters.length === 0 ||
          homeActiveFilters.some((filterId) => tags.includes(filterId));
        return matchesSearch && matchesFilter;
      });
    },
    [homeActiveFilters, normalizedHomeSearchKeyword]
  );

  const captureTools = useMemo(
    () => filterTools(SKILL_TOOL_ITEMS.filter((t) => t.category === "capture")),
    [filterTools]
  );

  const allegroTools = useMemo(
    () => filterTools(SKILL_TOOL_ITEMS.filter((t) => t.category === "allegro")),
    [filterTools]
  );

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

  const handleToolLinkClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (!isInteractionLocked) {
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
            placeholder="Search tools..."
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
                  tools.map((tool) => (
                    <div key={tool.id} className="h-full w-full">
                      <Item variant="outline" asChild role="listitem">
                        <Link
                          to={buildToolRoutePath(tool.id)}
                          className={isInteractionLocked ? "cursor-not-allowed opacity-60" : undefined}
                          onClick={handleToolLinkClick}
                          aria-disabled={isInteractionLocked}
                          tabIndex={isInteractionLocked ? -1 : undefined}
                        >
                          <ItemMedia variant="image">
                            <img
                              src={boomGif}
                              alt="BoomFlow preview"
                              className="brightness-60 grayscale"
                            />
                          </ItemMedia>
                          <ItemContent>
                            <ItemTitle className="line-clamp-1">
                              {tool.title}
                            </ItemTitle>
                            <ItemDescription className="line-clamp-1">
                              {tool.description}
                            </ItemDescription>
                          </ItemContent>
                          <ItemActions>
                            <IconPlaceholder className="size-4" lucide="SearchIcon" hugeicons="ArrowRight01Icon" remixicon="RiArrowRightSLine" />
                          </ItemActions>
                        </Link>
                      </Item>
                    </div>
                  ))
                ) : (
                  <div className="col-span-full py-8 text-center text-muted-foreground">
                    <p className="text-lg font-semibold">No tools found</p>
                    <p className="text-sm">Try adjusting your search or filters.</p>
                  </div>
                )}
              </ItemGroup>
            </TabsContent>
          );
        })}
      </Tabs>
    </div>
  );
});

HomeView.displayName = "HomeView";
