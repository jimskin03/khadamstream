import { cacheGet, cacheSet, TTL } from "./cache.js";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

const SITE_MARKERS = [
  "data-ptype",
  "zetaflix_player_option",
  "embed_url",
  "continue-btn",
  "og:title",
  "display-page",
  "main-content",
  "prev-lnk",
];

function useFlareSolverr(): boolean {
  return Boolean(
    process.env.FLARESOLVERR_URL?.trim() &&
      process.env.PENCURI_USE_FLARESOLVERR?.trim(),
  );
}

function documentUsable(html: string, url: string): boolean {
  if (!html || html.trim().length < 40) return false;
  if (url.includes("admin-ajax.php")) {
    return html.includes("embed_url") || /<iframe\b/i.test(html);
  }
  return SITE_MARKERS.some((marker) => html.includes(marker));
}

async function flareText(
  url: string,
  form?: Record<string, string>,
): Promise<string | null> {
  const endpoint = process.env.FLARESOLVERR_URL?.trim();
  if (!endpoint || !useFlareSolverr()) return null;
  const maxTimeout = Number(process.env.FLARESOLVERR_MAX_TIMEOUT || 60000);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const auth = process.env.FLARESOLVERR_AUTH_HEADER?.trim();
  if (auth) headers.Authorization = auth;
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        cmd: form ? "request.post" : "request.get",
        url,
        maxTimeout,
        waitInSeconds: Number(process.env.FLARESOLVERR_WAIT_IN_SECONDS || 4),
        postData: form ? new URLSearchParams(form).toString() : undefined,
      }),
      signal: AbortSignal.timeout(maxTimeout + 5000),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      status?: string;
      solution?: { response?: string };
    };
    if (data.status !== "ok" || !data.solution?.response) return null;
    return data.solution.response;
  } catch (error) {
    console.warn(
      `flaresolverr failed ${url}: ${error instanceof Error ? error.message : error}`,
    );
    return null;
  }
}

export async function fetchText(
  url: string,
  init: {
    method?: "GET" | "POST";
    referer?: string;
    form?: Record<string, string>;
    timeoutMs?: number;
  } = {},
): Promise<string | null> {
  const method = init.method ?? (init.form ? "POST" : "GET");
  const cacheKey = `${method}:${url}:${JSON.stringify(init.form ?? {})}`;
  if (method === "GET") {
    const cached = cacheGet<string>(cacheKey);
    if (cached) return cached;
  }
  const direct = await directFetch(url, method, init);
  if (direct && documentUsable(direct, url)) {
    if (method === "GET") cacheSet(cacheKey, direct, TTL.page);
    return direct;
  }
  const solved = await flareText(url, init.form);
  if (solved && documentUsable(solved, url)) {
    if (method === "GET") cacheSet(cacheKey, solved, TTL.page);
    return solved;
  }
  if (direct && method === "GET") cacheSet(cacheKey, direct, TTL.page);
  return direct ?? solved;
}

async function directFetch(
  url: string,
  method: "GET" | "POST",
  init: {
    referer?: string;
    form?: Record<string, string>;
    timeoutMs?: number;
  },
): Promise<string | null> {
  try {
    const headers: Record<string, string> = {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
    };
    if (init.referer) headers["Referer"] = init.referer;
    if (init.form) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      headers["X-Requested-With"] = "XMLHttpRequest";
    }
    const request: RequestInit = {
      method,
      redirect: "follow",
      signal: AbortSignal.timeout(init.timeoutMs ?? 20000),
      headers,
    };
    if (init.form) request.body = new URLSearchParams(init.form).toString();
    const response = await fetch(url, request);
    if (!response.ok) {
      console.warn(`fetch ${response.status} ${url}`);
      return null;
    }
    return await response.text();
  } catch (error) {
    console.warn(
      `fetch failed ${url}: ${error instanceof Error ? error.message : error}`,
    );
    return null;
  }
}
