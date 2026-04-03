// ultralibrarian-client.cjs
// Ultra Librarian search client – scrapes the server-rendered HTML search page.

const https = require("https");
const { URL } = require("url");

const SEARCH_URL = "https://app.ultralibrarian.com/Search";
const BASE_URL = "https://app.ultralibrarian.com";
const USER_AGENT = "BoomFlow/1.0";
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

/**
 * Search Ultra Librarian for components by part number.
 * @param {string} query  MPN or keyword
 * @param {number} [limit=10]
 * @returns {Promise<{hits: number, results: Array}>}
 */
async function searchUltraLibrarian(query, limit = 10) {
  try {
    const url = `${SEARCH_URL}?q=${encodeURIComponent(query)}`;
    const html = await fetchHtml(url);
    return parseSearchResults(html, limit);
  } catch (err) {
    // Never crash the caller – return empty results on network / parse error.
    console.error("[ultralibrarian-client] search failed:", err.message || err);
    return { hits: 0, results: [] };
  }
}

// ---------------------------------------------------------------------------
// HTML parser (regex-based, no external deps)
// ---------------------------------------------------------------------------

/**
 * Each result card in the HTML follows this structure:
 *
 *   <div class="search-result-item ul-fat-red-panel mb-3">
 *     ...
 *       <div class="text-center">{Manufacturer}</div>
 *       <a class="part-link" href="/details/{uuid}/{Manufacturer}/{MPN}?uid=...">{MPN}</a>
 *     ...
 *       <div class="search-result-item-description ...">{description}</div>
 *     ...
 *       model-available-active  | model-available-inactive
 *     ...
 *       model-availability-symbol-active / -inactive
 *       model-availability-footprint-active / -inactive
 *       model-availability-threed-active / -inactive
 *     ...
 *   </div>
 */
function parseSearchResults(html, limit) {
  const results = [];

  // Split HTML by each result card boundary.
  const cards = html.split('class="search-result-item ul-fat-red-panel');
  // First chunk is everything before the first card – skip it.
  for (let i = 1; i < cards.length && results.length < limit; i++) {
    const card = cards[i];
    const parsed = parseCard(card);
    if (parsed) {
      results.push(parsed);
    }
  }

  return { hits: results.length, results };
}

function parseCard(card) {
  // --- Detail link & MPN ---
  // href="/details/{uuid}/{Manufacturer}/{MPN}?uid=..."
  // Also handles the form without a UUID: /details/{Manufacturer}/{MPN}?uid=...
  const linkMatch = card.match(
    /href="(\/details\/[^"]+?)"/
  );
  if (!linkMatch) return null;

  const detailPath = linkMatch[1].split("&amp;")[0]; // strip &open=Pricing variants
  const detailUrl = `${BASE_URL}${decodeHtmlEntities(detailPath)}`;

  // Extract MPN from the path (last segment before query string).
  const pathOnly = detailPath.split("?")[0];
  const pathSegments = pathOnly.split("/").filter(Boolean); // ['details', uuid?, mfr, mpn]
  const mpn = decodeURIComponent(pathSegments[pathSegments.length - 1] || "");

  // --- Manufacturer ---
  // <div class="text-center">{Manufacturer}</div>  appears before the part-link.
  const mfrMatch = card.match(
    /<div class="text-center">([^<]+)<\/div>/
  );
  const manufacturer = mfrMatch ? mfrMatch[1].trim() : "";

  // --- Description ---
  const descMatch = card.match(
    /search-result-item-description[^>]*>\s*([\s\S]*?)\s*<\/div>/
  );
  const description = descMatch ? descMatch[1].replace(/<[^>]*>/g, "").trim() : "";

  // --- Component availability (overall) ---
  const available = card.includes("model-available-active");

  // --- Individual model availability ---
  const hasSymbol = card.includes("model-availability-symbol-active");
  const hasFootprint = card.includes("model-availability-footprint-active");
  const has3dModel = card.includes("model-availability-threed-active");

  return {
    source: "ultralibrarian",
    mpn,
    manufacturer,
    description,
    detailUrl,
    datasheetUrl: "", // not exposed on the search results page
    hasSymbol,
    hasFootprint,
    has3dModel,
    modelsAvailable: available,
  };
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function fetchHtml(url, redirectsLeft = MAX_REDIRECTS) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const reqOptions = {
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: parsed.pathname + parsed.search,
      method: "GET",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml",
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
        resolve(fetchHtml(next, redirectsLeft - 1));
        // Consume body so socket is freed.
        res.resume();
        return;
      }

      let data = "";
      res.on("data", (chunk) => {
        data += chunk;
      });
      res.on("end", () => resolve(data));
    });

    req.on("error", reject);
    req.setTimeout(TIMEOUT_MS, () => {
      req.destroy(new Error(`Request to ${url} timed out`));
    });
    req.end();
  });
}

function decodeHtmlEntities(str) {
  return str.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');
}

module.exports = { searchUltraLibrarian };
