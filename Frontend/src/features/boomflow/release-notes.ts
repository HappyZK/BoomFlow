export interface ReleaseNotesSection {
  title?: string;
  items: string[];
}

export interface ParsedReleaseNotes {
  lead: string | null;
  sections: ReleaseNotesSection[];
  hasMore: boolean;
  isEmpty: boolean;
}

export interface ParseReleaseNotesOptions {
  maxSections?: number;
  maxItems?: number;
  maxLeadChars?: number;
  maxItemChars?: number;
}

const DEFAULT_MAX_SECTIONS = 4;
const DEFAULT_MAX_ITEMS = 8;
const DEFAULT_MAX_LEAD_CHARS = 180;
const DEFAULT_MAX_ITEM_CHARS = 96;

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function stripInlineMarkdown(raw: string): string {
  let text = raw;
  // Remove Markdown images
  text = text.replace(/!\[[^\]]*]\([^)]*\)/g, "");
  // Keep link label from [label](url)
  text = text.replace(/\[([^\]]+)]\([^)]*\)/g, "$1");
  // Unwrap inline code
  text = text.replace(/`([^`]+)`/g, "$1");
  // Unwrap bold & strikethrough
  text = text.replace(/\*\*([^*]+)\*\*/g, "$1");
  text = text.replace(/__([^_]+)__/g, "$1");
  text = text.replace(/~~([^~]+)~~/g, "$1");
  // Unwrap italic *text* without touching bare asterisks
  text = text.replace(/(^|[\s(（【「『])\*([^*\n]+)\*(?=[\s)）】」』.,;:!?，。；：！？]|$)/g, "$1$2");
  // Remove simple HTML tags
  text = text.replace(/<\/?[a-zA-Z][^>]*>/g, "");
  return collapseWhitespace(text);
}

function truncateText(text: string, maxChars: number): { value: string; truncated: boolean } {
  const chars = Array.from(text);
  if (chars.length <= maxChars) {
    return { value: text, truncated: false };
  }
  const sliced = chars.slice(0, Math.max(1, maxChars - 1)).join("").trimEnd();
  return { value: `${sliced}…`, truncated: true };
}

function stripLeadingOrderNumber(text: string): string {
  return text.replace(/^\d+[.)、]\s*/, "").trim();
}

function extractBoldLeadIn(rawLine: string): string | null {
  const match = rawLine.match(/^\*\*([^*]+)\*\*(?:\s*[:：—-]|$)/);
  if (!match) return null;
  const label = stripInlineMarkdown(match[1]);
  return label || null;
}

function isVersionStubOnly(text: string): boolean {
  const single = collapseWhitespace(text);
  return single.length <= 36 && /^boomflow\s+v?\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/i.test(single);
}

interface RawSection {
  title?: string;
  h3Items: Array<{ title: string; boldSubLabels: string[]; hasDetails: boolean }>;
  topListItems: Array<{ text: string; truncated: boolean }>;
  paragraphs: string[];
  hasNestedDetails: boolean;
}

/**
 * Parses GitHub / Tauri release notes Markdown into a clean, compact summary
 * suitable for narrow OTA update cards while signaling when full details live on GitHub.
 */
export function parseReleaseNotes(
  rawNotes: string | null | undefined,
  options: ParseReleaseNotesOptions = {}
): ParsedReleaseNotes {
  const maxSections = options.maxSections ?? DEFAULT_MAX_SECTIONS;
  const maxItems = options.maxItems ?? DEFAULT_MAX_ITEMS;
  const maxLeadChars = options.maxLeadChars ?? DEFAULT_MAX_LEAD_CHARS;
  const maxItemChars = options.maxItemChars ?? DEFAULT_MAX_ITEM_CHARS;

  const normalized = String(rawNotes || "").replace(/\r\n/g, "\n").trim();
  if (!normalized || isVersionStubOnly(normalized)) {
    return { lead: null, sections: [], hasMore: false, isEmpty: true };
  }

  const lines = normalized.split("\n");
  let inCodeFence = false;
  let seenContentSection = false;
  let hasMore = false;

  const leadParagraphs: string[] = [];
  const rawSections: RawSection[] = [];
  let currentSection: RawSection | null = null;
  let currentH3: { title: string; boldSubLabels: string[]; hasDetails: boolean } | null = null;

  const ensureSection = (): RawSection => {
    if (!currentSection) {
      currentSection = {
        h3Items: [],
        topListItems: [],
        paragraphs: [],
        hasNestedDetails: false
      };
      rawSections.push(currentSection);
    }
    return currentSection;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (/^```/.test(trimmed)) {
      inCodeFence = !inCodeFence;
      hasMore = true;
      continue;
    }
    if (inCodeFence) {
      continue;
    }

    if (!trimmed) {
      continue;
    }

    // Horizontal rules
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      continue;
    }

    // HTML comments
    if (/^<!--.*-->$/.test(trimmed)) {
      continue;
    }

    // H1 heading: skip (redundant with dialog title / version badge)
    if (/^#\s+/.test(trimmed)) {
      continue;
    }

    // H2 heading: starts a new section
    const h2Match = trimmed.match(/^##\s+(.+)$/);
    if (h2Match) {
      seenContentSection = true;
      currentH3 = null;
      const title = stripInlineMarkdown(h2Match[1]);
      currentSection = {
        title: title || undefined,
        h3Items: [],
        topListItems: [],
        paragraphs: [],
        hasNestedDetails: false
      };
      rawSections.push(currentSection);
      continue;
    }

    // H3 / H4 heading: main highlight inside current section
    const h3Match = trimmed.match(/^#{3,4}\s+(.+)$/);
    if (h3Match) {
      seenContentSection = true;
      const sec = ensureSection();
      const cleanTitle = stripLeadingOrderNumber(stripInlineMarkdown(h3Match[1]));
      if (cleanTitle) {
        currentH3 = { title: cleanTitle, boldSubLabels: [], hasDetails: false };
        sec.h3Items.push(currentH3);
      }
      continue;
    }

    // List item (unordered or ordered)
    const listMatch = rawLine.match(/^(\s*)(?:[-*+]|\d+[.)])\s+(.+)$/);
    if (listMatch) {
      seenContentSection = true;
      const indent = listMatch[1].replace(/\t/g, "  ").length;
      const contentRaw = listMatch[2].trim();
      const sec = ensureSection();

      if (currentH3) {
        currentH3.hasDetails = true;
        sec.hasNestedDetails = true;
        if (indent <= 1 && currentH3.boldSubLabels.length < 3) {
          const boldLabel = extractBoldLeadIn(contentRaw);
          if (boldLabel) {
            currentH3.boldSubLabels.push(boldLabel);
          }
        }
        continue;
      }

      if (indent >= 2) {
        sec.hasNestedDetails = true;
        continue;
      }

      const cleaned = stripInlineMarkdown(contentRaw).replace(/[:：]+$/, "").trim();
      if (cleaned) {
        const clipped = truncateText(cleaned, maxItemChars);
        sec.topListItems.push({ text: clipped.value, truncated: clipped.truncated });
      }
      continue;
    }

    // Plain paragraph text
    const cleanedParagraph = stripInlineMarkdown(trimmed);
    if (!cleanedParagraph) {
      continue;
    }

    if (!seenContentSection) {
      leadParagraphs.push(cleanedParagraph);
    } else if (currentH3) {
      currentH3.hasDetails = true;
      ensureSection().hasNestedDetails = true;
    } else {
      ensureSection().paragraphs.push(cleanedParagraph);
    }
  }

  let lead: string | null = null;
  if (leadParagraphs.length > 0) {
    const joined = leadParagraphs.join(" ");
    const clipped = truncateText(joined, maxLeadChars);
    lead = clipped.value;
    if (clipped.truncated) {
      hasMore = true;
    }
  }

  const sections: ReleaseNotesSection[] = [];
  let totalItems = 0;

  for (const rawSec of rawSections) {
    if (rawSec.hasNestedDetails) {
      hasMore = true;
    }

    let candidateItems: string[] = [];
    if (rawSec.h3Items.length > 0) {
      if (rawSec.h3Items.length === 1 && rawSec.h3Items[0].boldSubLabels.length > 0) {
        const only = rawSec.h3Items[0];
        const combined = `${only.title}：${only.boldSubLabels.join("、")}`;
        const clipped = truncateText(combined, maxItemChars);
        if (clipped.truncated) hasMore = true;
        candidateItems = [clipped.value];
      } else {
        candidateItems = rawSec.h3Items.map((entry) => {
          const clipped = truncateText(entry.title, maxItemChars);
          if (clipped.truncated) hasMore = true;
          return clipped.value;
        });
      }
    } else if (rawSec.topListItems.length > 0) {
      candidateItems = rawSec.topListItems.map((entry) => {
        if (entry.truncated) hasMore = true;
        return entry.text;
      });
    } else if (rawSec.paragraphs.length > 0) {
      candidateItems = rawSec.paragraphs.slice(0, 2).map((paragraph) => {
        const clipped = truncateText(paragraph, maxItemChars);
        if (clipped.truncated) hasMore = true;
        return clipped.value;
      });
      if (rawSec.paragraphs.length > 2) {
        hasMore = true;
      }
    }

    if (candidateItems.length === 0) {
      continue;
    }

    if (sections.length >= maxSections || totalItems >= maxItems) {
      hasMore = true;
      continue;
    }

    const remaining = maxItems - totalItems;
    const kept = candidateItems.slice(0, remaining);
    if (kept.length < candidateItems.length) {
      hasMore = true;
    }

    sections.push({
      title: rawSec.title,
      items: kept
    });
    totalItems += kept.length;
  }

  const isEmpty = !lead && sections.length === 0;
  return { lead, sections, hasMore, isEmpty };
}

export function formatReleaseDate(rawDate: string | null | undefined): string | null {
  if (!rawDate) return null;
  const trimmed = rawDate.trim();
  if (!trimmed) return null;
  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) {
    return isoMatch[1];
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString().slice(0, 10);
}
