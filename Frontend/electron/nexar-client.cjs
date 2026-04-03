// nexar-client.cjs
// Nexar GraphQL API client for component search and CAD model downloads

const https = require("https");
const { URL } = require("url");

const TOKEN_URL = "https://identity.nexar.com/connect/token";
const GRAPHQL_URL = "https://api.nexar.com/graphql";

let cachedToken = null;
let tokenExpiresAt = 0;

/**
 * Get an OAuth2 access token using client credentials.
 * Caches the token and refreshes when near expiry.
 */
async function getAccessToken(clientId, clientSecret) {
  const now = Date.now();
  if (cachedToken && now < tokenExpiresAt - 60_000) {
    return cachedToken;
  }

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
    scope: "supply.domain",
  }).toString();

  const response = await fetchJson(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  if (!response.access_token) {
    throw new Error(`Nexar auth failed: ${response.error || "no access_token"}`);
  }

  cachedToken = response.access_token;
  tokenExpiresAt = now + (response.expires_in || 3600) * 1000;
  return cachedToken;
}

/**
 * Search components by MPN (Manufacturer Part Number).
 */
async function searchComponents(clientId, clientSecret, mpn, limit = 10) {
  const token = await getAccessToken(clientId, clientSecret);

  const query = `
    query SearchMpn($mpn: String!, $limit: Int!) {
      supSearchMpn(q: $mpn, limit: $limit) {
        hits
        results {
          part {
            mpn
            manufacturer {
              name
            }
            shortDescription
            bestDatasheet {
              url
            }
            specs {
              attribute {
                name
                shortname
              }
              displayValue
            }
            octopartUrl
            medianPrice1000 {
              price
              convertedPrice
              convertedCurrency
            }
          }
        }
      }
    }
  `;

  const data = await graphqlRequest(token, query, { mpn, limit });

  if (data.errors) {
    throw new Error(`Nexar GraphQL error: ${data.errors.map(e => e.message).join(", ")}`);
  }

  const search = data.data?.supSearchMpn;
  if (!search) return { hits: 0, results: [] };

  return {
    hits: search.hits || 0,
    results: (search.results || []).map(r => {
      const part = r.part;
      return {
        mpn: part.mpn || "",
        manufacturer: part.manufacturer?.name || "",
        description: part.shortDescription || "",
        datasheetUrl: part.bestDatasheet?.url || "",
        octopartUrl: part.octopartUrl || "",
        price: part.medianPrice1000?.convertedPrice ?? null,
        currency: part.medianPrice1000?.convertedCurrency || "USD",
        specs: (part.specs || []).reduce((acc, s) => {
          const key = s.attribute?.shortname || s.attribute?.name;
          if (key) acc[key] = s.displayValue || "";
          return acc;
        }, {}),
      };
    }),
  };
}

/**
 * Invalidate the cached token (e.g., on credential change).
 */
function clearTokenCache() {
  cachedToken = null;
  tokenExpiresAt = 0;
}

// -- Internal helpers --

function graphqlRequest(token, query, variables = {}) {
  return fetchJson(GRAPHQL_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, variables }),
  });
}

function fetchJson(url, options) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const reqOptions = {
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: parsed.pathname + parsed.search,
      method: options.method || "GET",
      headers: options.headers || {},
    };

    const req = https.request(reqOptions, (res) => {
      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => {
        try {
          resolve(JSON.parse(data));
        } catch {
          reject(new Error(`Invalid JSON response from ${url}: ${data.slice(0, 200)}`));
        }
      });
    });

    req.on("error", reject);
    req.setTimeout(30_000, () => {
      req.destroy(new Error(`Request to ${url} timed out`));
    });

    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

module.exports = {
  searchComponents,
  clearTokenCache,
};
