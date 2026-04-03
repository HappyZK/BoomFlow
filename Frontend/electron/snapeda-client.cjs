// snapeda-client.cjs
// SnapEDA search client – uses their public JSON search API (no auth required).

const https = require("https");
const { URL } = require("url");

const SEARCH_API_URL = "https://www.snapeda.com/api/v1/search_basic";
const AUTOCOMPLETE_URL = "https://www.snapeda.com/api/v1/search_autocomplete";
const PART_BASE_URL = "https://www.snapeda.com/parts";
const USER_AGENT = "BoomFlow/1.0";
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

/**
 * Search SnapEDA for components by part number.
 * Uses the public search_basic JSON API which returns structured data.
 *
 * @param {string} query  MPN or keyword
 * @param {number} [limit=10]
 * @returns {Promise<{hits: number, results: Array}>}
 */
async function searchSnapEDA(query, limit = 10) {
  try {
    const url =
      `${SEARCH_API_URL}?q=${encodeURIComponent(query)}` +
      `&has_symbol=1&has_footprint=1`;
    const json = await fetchJson(url);
    return normaliseResults(json, limit);
  } catch (err) {
    console.error("[snapeda-client] search failed:", err.message || err);
    return { hits: 0, results: [] };
  }
}

/**
 * Quick autocomplete lookup – returns an array of matching part number strings.
 * Useful for instant-search / typeahead in the UI.
 *
 * @param {string} query
 * @returns {Promise<string[]>}
 */
async function autocompleteSnapEDA(query) {
  try {
    const url = `${AUTOCOMPLETE_URL}?q=${encodeURIComponent(query)}`;
    const data = await fetchJson(url);
    return Array.isArray(data) ? data : [];
  } catch (err) {
    console.error("[snapeda-client] autocomplete failed:", err.message || err);
    return [];
  }
}

// ---------------------------------------------------------------------------
// Result normalisation
// ---------------------------------------------------------------------------

/**
 * The search_basic API returns JSON shaped like:
 * {
 *   hits: number,
 *   results: [
 *     {
 *       name: string,
 *       part_number: string,
 *       manufacturer: string,
 *       short_description: string,
 *       urlname: string,
 *       datasheeturl: string,
 *       has_symbol: 0|1,
 *       has_footprint: 0|1,
 *       has_3d: 0|1,
 *       has_datasheet: 0|1,
 *       ...
 *     }
 *   ]
 * }
 */
function normaliseResults(json, limit) {
  if (!json || typeof json.hits !== "number") {
    return { hits: 0, results: [] };
  }

  const raw = Array.isArray(json.results) ? json.results : [];
  const results = raw.slice(0, limit).map((r) => {
    const partName = r.name || r.part_number || r.urlname || "";
    const mfr = r.manufacturer || "";
    const urlName = r.urlname || partName;

    // Build the detail page URL:
    // https://www.snapeda.com/parts/{urlname}/{manufacturer}/view-part/
    const detailUrl = `${PART_BASE_URL}/${encodeURIComponent(urlName)}/${encodeURIComponent(mfr)}/view-part/`;

    return {
      source: "snapeda",
      mpn: partName,
      manufacturer: mfr,
      description: r.short_description || "",
      detailUrl,
      datasheetUrl: r.datasheeturl || "",
      hasSymbol: r.has_symbol === 1,
      hasFootprint: r.has_footprint === 1,
      has3dModel: r.has_3d === 1,
    };
  });

  return { hits: json.hits, results };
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

module.exports = { searchSnapEDA, autocompleteSnapEDA };
