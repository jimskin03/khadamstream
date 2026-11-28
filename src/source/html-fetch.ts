import { Stream } from "@stremio-addon/sdk";
import axios from "axios";
import { matchTitle, Search } from "../utils/fuse.js";
import { ENV } from "../utils/env.js";

export interface SiteHit extends Search {
  url: string;
  year?: number;
  type: "movie" | "series";
}

export interface FetchedPage {
  status: number;
  text: string;
  cookies: string;
}

const browserHeaders = {
  "User-Agent": ENV.USER_AGENT,
  Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

function cookieHeader(
  setCookie: string | string[] | undefined,
  previous = "",
): string {
  const fresh = (Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [])
    .map((cookie) => cookie.split(";")[0]?.trim())
    .filter((cookie): cookie is string => Boolean(cookie));
  const jar = new Map<string, string>();
  for (const cookie of [...previous.split(";"), ...fresh]) {
    const part = cookie.trim();
    const name = part.split("=")[0];
    if (!name || !part.includes("=")) continue;
    jar.set(name, part);
  }
  return [...jar.values()].join("; ");
}

export async function fetchText(
  url: string,
  init: {
    method?: "GET" | "POST";
    referer?: string;
    cookies?: string;
    userAgent?: string;
    form?: Record<string, string>;
  } = {},
): Promise<FetchedPage | null> {
  try {
    const response = await axios.request<string>({
      url,
      method: init.method ?? (init.form ? "POST" : "GET"),
      timeout: 15000,
      responseType: "text",
      data: init.form ? new URLSearchParams(init.form).toString() : undefined,
      headers: {
        ...browserHeaders,
        ...(init.userAgent ? { "User-Agent": init.userAgent } : {}),
        ...(init.referer ? { Referer: init.referer } : {}),
        ...(init.cookies ? { Cookie: init.cookies } : {}),
        ...(init.form
          ? {
              "Content-Type": "application/x-www-form-urlencoded",
              "X-Requested-With": "XMLHttpRequest",
            }
          : {}),
      },
      validateStatus: () => true,
    });
    const text =
      typeof response.data === "string" ? response.data : String(response.data);
    if (response.status >= 400) return null;
    return {
      status: response.status,
      text,
      cookies: cookieHeader(response.headers["set-cookie"], init.cookies),
    };
  } catch {
    return null;
  }
}

export function resolveUrl(base: string, href: string): string {
  return new URL(href, base).href;
}

export function yearFromText(value: string): number | undefined {
  const match = value.match(/\((\d{4})\)\s*$/) ?? value.match(/-(\d{4})$/);
  if (!match?.[1]) return undefined;
  const year = Number(match[1]);
  return year >= 1900 && year <= 2100 ? year : undefined;
}

export function cleanSiteTitle(title: string): string {
  return title.replace(/\s*\((\d{4})\)\s*$/, "").trim();
}

export function pickSiteHit<T extends SiteHit>(
  hits: T[],
  content: {
    title: string;
    altTitle?: string;
    year?: number;
    season?: number;
    type: string;
  },
): T | null {
  const wanted = content.type === "series" ? "series" : "movie";
  const typed = hits.filter((hit) => hit.type === wanted);
  const yearMatched = typed.filter(
    (hit) => !content.year || !hit.year || hit.year === content.year,
  );
  if (yearMatched.length === 0) return null;
  try {
    return (
      matchTitle(
        yearMatched,
        content.title,
        content.year,
        content.season,
        content.altTitle,
      )[0] ?? null
    );
  } catch {
    return null;
  }
}

const DIRECT_MEDIA = /\.(m3u8|mp4|mkv)(\?|$)/i;

export function embedStream(options: {
  displayName: string;
  providerName: string;
  formatTitle: string;
  label: string;
  targetUrl: string;
}): Stream {
  const label = options.label.trim() || options.providerName;
  const direct = DIRECT_MEDIA.test(options.targetUrl);
  return {
    name: options.displayName,
    description: `${options.formatTitle}\n${label}`,
    ...(direct ? { url: options.targetUrl } : { externalUrl: options.targetUrl }),
    behaviorHints: {
      notWebReady: true,
      bingeGroup: `${options.displayName}-${label}`,
      filename: `${options.formatTitle}-${options.providerName}`,
    },
  };
}
