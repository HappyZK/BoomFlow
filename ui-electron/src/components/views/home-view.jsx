
import { useMemo, useRef, useState, useEffect, useCallback } from "react";
import { ChevronRight, SearchIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { Toggle } from "@/components/ui/toggle";
import { SKILL_TOOL_ITEMS, HOME_TOOL_FILTER_ITEMS } from "@/lib/constants";

export function HomeView({
  openTool,
  busy,
  toolSwitchTransition,
  isBackToHomeTransition,
  setHomeHiddenToolId,
  setToolSwitchTransition,
  homeHiddenToolId,
  TOOL_SWITCH_CARD_DURATION_MS = 320
}) {
  const [homeSearchKeyword, setHomeSearchKeyword] = useState("");
  const [homeActiveFilters, setHomeActiveFilters] = useState([]);
  const homeSearchInputRef = useRef(null);
  const contentRootRef = useRef(null);
  const toolOpenTimerRef = useRef(null);

  const isInteractionLocked = busy || Boolean(toolSwitchTransition) || isBackToHomeTransition;

  const normalizedHomeSearchKeyword = homeSearchKeyword.trim().toLowerCase();

  const visibleHomeToolItems = useMemo(() => {
    return SKILL_TOOL_ITEMS.filter((tool) => {
      const tags = Array.isArray(tool.tags) ? tool.tags : [];
      const searchable = `${tool.title} ${tool.description} ${tags.join(" ")}`.toLowerCase();
      const matchesSearch = !normalizedHomeSearchKeyword || searchable.includes(normalizedHomeSearchKeyword);
      const matchesFilter =
        homeActiveFilters.length === 0 ||
        homeActiveFilters.some((filterId) => tags.includes(filterId));
      return matchesSearch && matchesFilter;
    });
  }, [homeActiveFilters, normalizedHomeSearchKeyword]);

  const handleHomeFilterToggle = useCallback((filterId, pressed) => {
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

  const handleToolCardOpen = useCallback(
    (event, tool) => {
      if (isInteractionLocked) {
        return;
      }

      const prefersReducedMotion =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (prefersReducedMotion) {
        openTool(tool.id);
        return;
      }

      const cardElement = event.currentTarget.closest("[data-tool-item-card]");
      const rootElement = contentRootRef.current;
      if (!cardElement || !rootElement) {
        openTool(tool.id);
        return;
      }

      const cardRect = cardElement.getBoundingClientRect();
      const rootRect = rootElement.getBoundingClientRect();
      const scrollViewportElement = rootElement.closest("[data-slot='scroll-area-viewport']");
      const scrollTop =
        scrollViewportElement && typeof scrollViewportElement.scrollTop === "number"
          ? scrollViewportElement.scrollTop
          : 0;
      const targetTop = rootRect.top + scrollTop;

      setHomeHiddenToolId(tool.id);
      setToolSwitchTransition({
        id: tool.id,
        title: tool.title,
        description: tool.description,
        top: cardRect.top,
        left: cardRect.left,
        width: cardRect.width,
        deltaY: targetTop - cardRect.top,
        moving: false
      });

      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setToolSwitchTransition((previous) =>
            previous && previous.id === tool.id ? { ...previous, moving: true } : previous
          );
        });
      });

      if (toolOpenTimerRef.current !== null) {
        window.clearTimeout(toolOpenTimerRef.current);
      }

      toolOpenTimerRef.current = window.setTimeout(() => {
        openTool(tool.id);
        setToolSwitchTransition(null);
        setHomeHiddenToolId("");
        toolOpenTimerRef.current = null;
      }, TOOL_SWITCH_CARD_DURATION_MS);
    },
    [isInteractionLocked, openTool, setHomeHiddenToolId, setToolSwitchTransition, TOOL_SWITCH_CARD_DURATION_MS]
  );

  useEffect(() => {
    const handleKeyDown = (event) => {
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

  useEffect(() => {
    return () => {
      if (toolOpenTimerRef.current !== null) {
        window.clearTimeout(toolOpenTimerRef.current);
        toolOpenTimerRef.current = null;
      }
    };
  }, []);

  return (
    <div ref={contentRootRef} className="space-y-4">
      <div className="space-y-2">
        <InputGroup>
          <InputGroupAddon>
            <SearchIcon className="h-4 w-4" />
          </InputGroupAddon>
          <InputGroupInput
            ref={homeSearchInputRef}
            placeholder="Search tools..."
            value={homeSearchKeyword}
            onChange={(event) => setHomeSearchKeyword(event.target.value)}
            disabled={isInteractionLocked}
          />
          <InputGroupAddon align="inline-end">
            <Kbd>Ctrl+K</Kbd>
          </InputGroupAddon>
        </InputGroup>
        <div className="flex flex-wrap items-center gap-2">
          {HOME_TOOL_FILTER_ITEMS.map((filterItem) => {
            const FilterIcon = filterItem.icon;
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
                <FilterIcon className="mr-2 h-4 w-4" />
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

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visibleHomeToolItems.length ? (
          visibleHomeToolItems.map((tool) => (
            <Card
              key={tool.id}
              data-tool-item-card
              className={`transition-all hover:border-primary/50 hover:shadow-md cursor-pointer gap-2 ${
                homeHiddenToolId === tool.id ? "opacity-0" : "opacity-100"
              }`}
              onClick={(event) => handleToolCardOpen(event, tool)}
            >
              <CardHeader className="pb-0">
                <CardTitle className="text-base">{tool.title}</CardTitle>
                <CardDescription className="line-clamp-2 min-h-[2.5rem]">{tool.description}</CardDescription>
              </CardHeader>
              <CardFooter className="pt-0 justify-end">
                 <Button variant="secondary" className="pointer-events-none px-4">
                    Open Tool
                    <ChevronRight/>
                 </Button>
              </CardFooter>
            </Card>
          ))
        ) : (
          <div className="col-span-full py-8 text-center text-muted-foreground">
            <p className="text-lg font-semibold">No tools found</p>
            <p className="text-sm">Try adjusting your search or filters.</p>
          </div>
        )}
      </div>
    </div>
  );
}
