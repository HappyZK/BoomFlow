import { useMemo, useRef, useState, useEffect, useCallback } from "react";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder"
import { useTheme } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter,
} from "@/components/ui/card"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { MagicCard } from "@/components/ui/magic-card";
import { Toggle } from "@/components/ui/toggle";
import {
  HOME_TOOL_FILTER_ITEMS,
  SKILL_TOOL_ITEMS
} from "@/features/boomskill/constants";
import type {
  HomeToolFilterItem,
  SkillToolItem
} from "@/features/boomskill/types";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemHeader,
  ItemTitle,
  ItemMedia,
  ItemActions,
} from "@/components/ui/item"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger
} from "@/components/ui/tabs";

interface HomeViewProps {
  openTool: (toolId: string) => void;
  busy: boolean;
}

export function HomeView({ openTool, busy }: HomeViewProps) {
  const [homeSearchKeyword, setHomeSearchKeyword] = useState("");
  const [homeActiveFilters, setHomeActiveFilters] = useState<HomeToolFilterItem["id"][]>([]);
  const homeSearchInputRef = useRef<HTMLInputElement | null>(null);
  const { resolvedTheme } = useTheme();
  const isInteractionLocked = busy;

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

  const handleToolCardOpen = useCallback(
    (tool: SkillToolItem) => {
      if (isInteractionLocked) {
        return;
      }
      openTool(tool.id);
    },
    [isInteractionLocked, openTool]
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


  const items = [
    {
      name: 'Richard Payne',
      email: 'pwright@yahoo.com',
      avatarImage: 'https://cdn.shadcnstudio.com/ss-assets/avatar/avatar-1.png',
      content:
        'Richard Payne is a remarkable individual known for his exceptional skills and expertise in various fields. With a strong background in technology and a passion for innovation, Richard has made significant contributions to the industry.'
    },
    {
      name: 'Jordan Stevenson',
      email: 'wramirez@outlook.com',
      avatarImage: 'https://cdn.shadcnstudio.com/ss-assets/avatar/avatar-2.png',
      content:
        'Jordan Stevenson is a talented individual with a passion for technology and innovation. Jordan has made significant contributions to various projects and has a deep understanding of programming languages and frameworks.'
    },
    {
      name: 'Nicholas Tanner',
      email: 'snguyen@icloud.com',
      avatarImage: 'https://cdn.shadcnstudio.com/ss-assets/avatar/avatar-3.png',
      content:
        'Nicholas Tanner is a highly skilled individual with a strong passion for technology and innovation. Nicholas has made significant contributions to numerous projects and possesses a deep understanding of various programming languages and frameworks.'
    }
  ]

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

      <Tabs defaultValue="Capture">
        <TabsList>
          <TabsTrigger value="Capture">
            <IconPlaceholder
              lucide="CodeIcon"
              hugeicons="CodeIcon"
              remixicon="RiFileImageLine"
            />
            Capture
          </TabsTrigger>
          <TabsTrigger value="Allegro">
            <IconPlaceholder
              lucide="AppWindowIcon"
              hugeicons="CursorInWindowIcon"
              remixicon="RiFileTextLine"
            />
            Allegro
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {/* {item.content} */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visibleHomeToolItems.length ? (
          visibleHomeToolItems.map((tool) => (
            <div key={tool.id} className="h-full w-full cursor-pointer" onClick={() => handleToolCardOpen(tool)}>

              {/* <MagicCard className="h-full w-full rounded-xl p-px transition-all hover:shadow-md">
                        <div className="flex h-full flex-col gap-2 rounded-[inherit] p-4">
                          <div className="space-y-1.5">
                            <h3 className="text-base font-semibold leading-none tracking-tight">{tool.title}</h3>
                            <p className="text-sm text-muted-foreground">{tool.description}</p>
                          </div>
                          <div className="flex-1" />
                          <Button variant="outline" className="w-full">
                            Open Tool
                            <ChevronRight />
                          </Button>
                        </div>
                      </MagicCard> */}

              {/* <div className="flex w-full max-w-xl flex-col gap-6">
                <ItemGroup className="">

                  <Item variant="outline">
                    <ItemHeader className="aspect-square w-full rounded-sm object-cover">
                      <img
                        src="https://images.unsplash.com/photo-1604076850742-4c7221f3101b?q=80&w=1887&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxwaG90by1wYWdlfHx8fGVufDB8fHx8fA%3D%3D"
                        alt="Photo by mymind on Unsplash"
                        title="Photo by mymind on Unsplash"
                        className="relative aspect-video w-full object-cover brightness-60 grayscale"
                      />
                    </ItemHeader>
                    <ItemContent>
                      <ItemTitle>{tool.title}</ItemTitle>
                      <ItemDescription> {tool.description}</ItemDescription>
                    </ItemContent>
                  </Item>

                </ItemGroup>
              </div> */}

              <ItemGroup>
                <Item key={tool.title} variant="outline" asChild role="listitem">
                  <a href="#">
                    <ItemMedia variant="image">
                      <img
                        src="https://images.unsplash.com/photo-1604076850742-4c7221f3101b?q=80&w=1887&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxwaG90by1wYWdlfHx8fGVufDB8fHx8fA%3D%3D"
                        alt="Photo by mymind on Unsplash"
                        title="Photo by mymind on Unsplash"
                        className="brightness-60 grayscale"
                      />
                    </ItemMedia>
                    <ItemContent >
                      <ItemTitle className="line-clamp-1">
                        {tool.title}
                      </ItemTitle>
                      <ItemDescription className="line-clamp-1">
                        {tool.description}
                      </ItemDescription>
                    </ItemContent>
                    {/* <ItemContent className="flex-none text-center">
                        <ItemDescription>{tool.description}</ItemDescription>
                      </ItemContent> */}
                    <ItemActions>
                      <IconPlaceholder lucide="SearchIcon" hugeicons="ArrowRight01Icon" remixicon="RiArrowRightSLine" />
                    </ItemActions>
                  </a>
                </Item>
              </ItemGroup>





              {/* <Card className="p-0 ring-0">
                <MagicCard
                  gradientColor={resolvedTheme === "dark" ? "#262626" : "#aaaaaa55"}
                  className="p-px"
                >
                  <CardHeader className="p-4">
                    <CardTitle>{tool.title}</CardTitle>
                    <CardDescription>
                      {tool.description}
                    </CardDescription>
                  </CardHeader> */}
              {/* <CardContent></CardContent> */}
              {/* <CardFooter>
                            <Button variant="outline" className="w-full" size="lg">
                              Open Tool
                              <ChevronRight />
                            </Button>
                          </CardFooter> */}
              {/* </MagicCard>
              </Card> */}

            </div>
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
