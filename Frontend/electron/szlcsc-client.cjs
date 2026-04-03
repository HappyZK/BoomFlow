// szlcsc-client.cjs
// 立创商城 (LCSC / SZLCSC) search client – scrapes the server-rendered HTML
// search page and extracts the embedded __NEXT_DATA__ / __PROPS__ JSON.

const https = require("https");
const { URL } = require("url");

const SEARCH_URL = "https://so.szlcsc.com/global.html";
const ITEM_BASE_URL = "https://item.szlcsc.com";
const USER_AGENT = "BoomFlow/1.0";
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

/**
 * Search 立创商城 for components by part number or keyword.
 * @param {string} query  MPN or keyword
 * @param {number} [limit=10]
 * @returns {Promise<{hits: number, results: Array}>}
 */
async function searchSzlcsc(query, limit = 10) {
  try {
    const url = `${SEARCH_URL}?k=${encodeURIComponent(query)}`;
    const html = await fetchHtml(url);
    return parseSearchResults(html, limit);
  } catch (err) {
    // Never crash the caller – return empty results on network / parse error.
    console.error("[szlcsc-client] search failed:", err.message || err);
    return { hits: 0, results: [] };
  }
}

// ---------------------------------------------------------------------------
// HTML parser – extract embedded JSON data
// ---------------------------------------------------------------------------

function parseSearchResults(html, limit) {
  const products = extractProductList(html);
  if (!products || products.length === 0) {
    return { hits: 0, results: [] };
  }

  const results = [];
  for (let i = 0; i < products.length && results.length < limit; i++) {
    const parsed = mapProduct(products[i]);
    if (parsed) {
      results.push(parsed);
    }
  }

  return { hits: results.length, results };
}

/**
 * Try multiple patterns to locate the product list JSON embedded in the HTML:
 *  1. <script id="__NEXT_DATA__" type="application/json">...</script>
 *  2. window.__PROPS__ = {...}
 *  3. window.__NEXT_DATA__ = {...}
 */
function extractProductList(html) {
  // Pattern 1: Next.js __NEXT_DATA__ script tag
  const nextDataMatch = html.match(
    /<script\s+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/
  );
  if (nextDataMatch) {
    try {
      const data = JSON.parse(nextDataMatch[1]);
      const list =
        data?.props?.pageProps?.soData?.searchResult?.productRecordList ||
        data?.props?.pageProps?.productRecordList;
      if (Array.isArray(list)) return list;
    } catch { /* ignore parse errors, try next pattern */ }
  }

  // Pattern 2: window.__PROPS__ = {...}
  const propsMatch = html.match(
    /window\.__PROPS__\s*=\s*(\{[\s\S]*?\});?\s*(?:<\/script>|\n)/
  );
  if (propsMatch) {
    try {
      const data = JSON.parse(propsMatch[1]);
      const list =
        data?.pageProps?.soData?.searchResult?.productRecordList ||
        data?.pageProps?.productRecordList;
      if (Array.isArray(list)) return list;
    } catch { /* ignore */ }
  }

  // Pattern 3: window.__NEXT_DATA__ = {...}
  const nextDataAssign = html.match(
    /window\.__NEXT_DATA__\s*=\s*(\{[\s\S]*?\});?\s*(?:<\/script>|\n)/
  );
  if (nextDataAssign) {
    try {
      const data = JSON.parse(nextDataAssign[1]);
      const list =
        data?.props?.pageProps?.soData?.searchResult?.productRecordList ||
        data?.props?.pageProps?.productRecordList;
      if (Array.isArray(list)) return list;
    } catch { /* ignore */ }
  }

  return null;
}

function mapProduct(record) {
  // The product data is nested inside productVO on szlcsc.com
  const vo = record.productVO || record;
  const mpn = vo.productModel || "";
  if (!mpn) return null;

  const manufacturer = vo.productGradePlateName || record.lightBrandName || "";
  const productCode = vo.productCode || "";
  const productId = vo.productId || productCode;

  // Build description from available fields
  const parts = [];
  if (vo.productName) parts.push(vo.productName);
  if (vo.encapsulationModel) parts.push(`Package: ${vo.encapsulationModel}`);
  if (record.lightCatalogName) parts.push(record.lightCatalogName);
  const description = parts.join(" | ");

  // Detail page URL
  const detailUrl = productId
    ? `${ITEM_BASE_URL}/${productId}.html`
    : "";

  return {
    source: "szlcsc",
    mpn,
    manufacturer,
    description,
    detailUrl,
    datasheetUrl: vo.pdfUrl || vo.datasheetUrl || "",
    hasSymbol: false,
    hasFootprint: false,
    has3dModel: false,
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

module.exports = { searchSzlcsc };
