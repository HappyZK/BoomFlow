// componentsearchengine-client.cjs
// Component Search Engine (SamacSys) search client – uses their public
// suggestion JSON API with a fallback to empty results on failure.

const https = require("https");
const { URL } = require("url");

const API_URL = "https://componentsearchengine.com/partApi/suggestion";
const PART_VIEW_BASE = "https://componentsearchengine.com/part-view";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

/**
 * Search Component Search Engine (SamacSys) for components by part number.
 * @param {string} query  MPN or keyword
 * @param {number} [limit=10]
 * @returns {Promise<{hits: number, results: Array}>}
 */
async function searchComponentSearchEngine(query, limit = 10) {
  try {
    const url = `${API_URL}?partNumber=${encodeURIComponent(query)}`;
    const data = await fetchJson(url);
    return parseApiResults(data, limit);
  } catch (err) {
    // JSON API may return 403 or fail – return empty results gracefully.
    console.error("[componentsearchengine-client] search failed:", err.message || err);
    return { hits: 0, results: [] };
  }
}

// ---------------------------------------------------------------------------
// Result parsing
// ---------------------------------------------------------------------------

function parseApiResults(data, limit) {
  // The API returns { success, data: { suggestions: [...] } } or { suggestions: [...] }
  const suggestions = Array.isArray(data)
    ? data
    : Array.isArray(data?.data?.suggestions)
      ? data.data.suggestions
      : Array.isArray(data?.suggestions)
        ? data.suggestions
        : [];

  const results = [];
  for (let i = 0; i < suggestions.length && results.length < limit; i++) {
    const mapped = mapSuggestion(suggestions[i]);
    if (mapped) {
      results.push(mapped);
    }
  }

  return { hits: results.length, results };
}

function mapSuggestion(s) {
  const mpn = s.part_name || s.partName || "";
  if (!mpn) return null;

  const manufacturer = s.manufacturer || "";
  const description = s.ihs_description || s.description || "";

  // SamacSys marks released parts as having models
  const isReleased =
    (s["Samacsys Status"] || s.samacsysStatus || s.status || "") === "Released";

  // Detail URL: /part-view/{part_name}/{manufacturer}
  const detailUrl =
    mpn && manufacturer
      ? `${PART_VIEW_BASE}/${encodeURIComponent(mpn)}/${encodeURIComponent(manufacturer)}`
      : mpn
        ? `${PART_VIEW_BASE}/${encodeURIComponent(mpn)}`
        : "";

  return {
    source: "componentsearchengine",
    mpn,
    manufacturer,
    description,
    detailUrl,
    datasheetUrl: s.datasheetUrl || s.datasheet_url || "",
    hasSymbol: isReleased,
    hasFootprint: isReleased,
    has3dModel: false,
  };
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function fetchJson(url, redirectsLeft = MAX_REDIRECTS) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const reqOptions = {
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: parsed.pathname + parsed.search,
      method: "GET",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
        Referer: "https://componentsearchengine.com/",
      },
    };

    const req = https.request(reqOptions, (res) => {
      // Follow redirects.
      if (
        (res.statusCode === 301 || res.statusCode === 302 || res.statusCode === 307) &&
        res.headers.location
      ) {
        if (redirectsLeft <= 0) {
          reject(new Error("Too many redirects"));
          return;
        }
        const next = new URL(res.headers.location, url).href;
        resolve(fetchJson(next, redirectsLeft - 1));
        res.resume();
        return;
      }

      if (res.statusCode && res.statusCode >= 400) {
        let body = "";
        res.on("data", (chunk) => { body += chunk; });
        res.on("end", () => {
          reject(new Error(`HTTP ${res.statusCode} from ${url}: ${body.slice(0, 200)}`));
        });
        return;
      }

      let data = "";
      res.on("data", (chunk) => {
        data += chunk;
      });
      res.on("end", () => {
        try {
          resolve(JSON.parse(data));
        } catch {
          reject(new Error(`Invalid JSON from ${url}: ${data.slice(0, 200)}`));
        }
      });
    });

    req.on("error", reject);
    req.setTimeout(TIMEOUT_MS, () => {
      req.destroy(new Error(`Request to ${url} timed out`));
    });
    req.end();
  });
}

module.exports = { searchComponentSearchEngine };
