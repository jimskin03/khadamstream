import {
  CatalogHandlerArgs,
  ContentType,
  MetaDetail,
  MetaPreview,
  Stream,
  Subtitle,
} from "@stremio-addon/sdk";
import * as cheerio from "cheerio";
import { randomUUID } from "node:crypto";
import { Prefix, UserConfig } from "../lib/manifest.js";
import {
  destroySession,
  FlareSolverrCookie,
  getFlareSolverr,
  parseDataFromFlaresolverr,
  postFlareSolverr,
} from "../utils/browser/flaresolverr.js";
import { cache, TTL_MS } from "../utils/cache.js";
import { ENV } from "../utils/env.js";
import { handleError } from "../utils/error.js";
import { formatStreamTitle } from "../utils/format.js";
import {
  cleanSiteTitle,
  embedStream,
  FetchedPage,
  fetchText,
  pickSiteHit,
  resolveUrl,
  SiteHit,
  yearFromText,
} from "./html-fetch.js";
import { ContentDetail } from "./meta.js";
import { BaseProvider } from "./provider.js";

export interface PencuriPlayer {
  post: string;
  nume: string;
  type: string;
  label: string;
}

export interface PencuriEpisode {
  url: string;
  season: number;
  episode: number;
}

export interface PencuriDownloadEpisode {
  season: number;
  episode: number;
  linkUrl: string;
}

const FLARE_SESSION = "pencuri";
const SITE_MARKERS = [
  "data-ptype",
  "zetaflix_player_option",
  "season-links-wrapper",
  "prev-lnk",
  "display-page",
  'id="main-content"',
  "id='main-content'",
];

let warming: Promise<{ cookies: string; userAgent?: string } | null> | null =
  null;

export function pencuriDocumentUsable(html: string, url: string): boolean {
  if (!html || html.trim().length < 40) return false;
  if (url.includes("admin-ajax.php") || html.includes("embed_url")) {
    return html.includes("embed_url") || /<iframe\b/i.test(html);
  }
  return SITE_MARKERS.some((marker) => html.includes(marker));
}

export function textFromFlareSolverr(html: string): string {
  const parsed = parseDataFromFlaresolverr(html);
  return typeof parsed === "string" ? parsed : JSON.stringify(parsed);
}

function cookieHeader(cookies: FlareSolverrCookie[] | undefined): string {
  if (!cookies?.length) return "";
  return cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
}

const EPISODE_PATTERNS = [
  /s0*(\d+)e0*(\d+)/i,
  /s0*(\d+)[-_]?ep0*(\d+)/i,
  /s0*(\d+)[-_]e0*(\d+)/i,
  /season[-_]?0*(\d+)[-_]?episode[-_]?0*(\d+)/i,
];

export function parsePencuriSearch(html: string, baseUrl: string): SiteHit[] {
  const $ = cheerio.load(html);
  const hits: SiteHit[] = [];
  const seen = new Set<string>();
  $("a[data-ptype]").each((_, el) => {
    const ptype = $(el).attr("data-ptype");
    const href = $(el).attr("href");
    const rawTitle = $(el).attr("title") || $(el).text();
    if (!href || !rawTitle || (ptype !== "movies" && ptype !== "tvshows")) {
      return;
    }
    const url = resolveUrl(baseUrl, href);
    if (seen.has(url)) return;
    seen.add(url);
    const slug = url.split("/").filter(Boolean).pop() || "";
    const hit: SiteHit = {
      title: cleanSiteTitle(rawTitle),
      url,
      type: ptype === "tvshows" ? "series" : "movie",
    };
    const year = yearFromText(rawTitle) ?? yearFromText(slug);
    if (year) hit.year = year;
    hits.push(hit);
  });
  return hits;
}

export function parsePencuriEpisodes(
  html: string,
  baseUrl: string,
): PencuriEpisode[] {
  const $ = cheerio.load(html);
  const episodes: PencuriEpisode[] = [];
  const seen = new Set<string>();
  $("a[href*='/episodes/']").each((_, el) => {
    const href = $(el).attr("href");
    if (!href) return;
    const url = resolveUrl(baseUrl, href).split("?")[0] || "";
    if (!url || seen.has(url)) return;
    const slug = url.toLowerCase();
    for (const pattern of EPISODE_PATTERNS) {
      const match = slug.match(pattern);
      if (!match?.[1] || !match[2]) continue;
      seen.add(url);
      episodes.push({
        url,
        season: Number(match[1]),
        episode: Number(match[2]),
      });
      break;
    }
  });
  return episodes;
}

export function parsePencuriDownloadEpisodes(
  html: string,
  baseUrl: string,
): PencuriDownloadEpisode[] {
  const $ = cheerio.load(html);
  const episodes: PencuriDownloadEpisode[] = [];
  const seen = new Set<string>();
  $(".season-links-wrapper").each((_, seasonEl) => {
    const seasonAttr = Number($(seasonEl).attr("data-season"));
    let season = Number.isFinite(seasonAttr) && seasonAttr > 0 ? seasonAttr : 0;
    let episode = 0;
    $(seasonEl)
      .find("tr")
      .each((_, row) => {
        const rowEl = $(row);
        if (rowEl.hasClass("episode-title-row")) {
          const text = rowEl.text().replace(/\s+/g, " ");
          const coded = text.match(/S\s*0*(\d+)\s*E\s*0*(\d+)/i);
          const numbered = text.match(/\bEP\s*0*(\d+)/i);
          if (coded?.[1] && coded[2]) {
            season = Number(coded[1]);
            episode = Number(coded[2]);
          } else if (numbered?.[1]) {
            episode = Number(numbered[1]);
          } else {
            episode = 0;
          }
          return;
        }
        if (!season || !episode) return;
        const href = rowEl.find("a[href*='/links/']").attr("href");
        if (!href) return;
        const key = `${season}:${episode}`;
        if (seen.has(key)) return;
        seen.add(key);
        episodes.push({
          season,
          episode,
          linkUrl: resolveUrl(baseUrl, href),
        });
      });
  });
  return episodes;
}

export function parsePencuriEpisodeUrl(
  html: string,
  baseUrl: string,
): string | null {
  const $ = cheerio.load(html);
  const preferred = $("a.prev-lnk[href*='/episodes/']").attr("href");
  const href =
    preferred ||
    $("a[href*='/episodes/']")
      .toArray()
      .map((el) => $(el).attr("href") || "")
      .find((value) => /\/episodes\/[^/]+\/?$/.test(value));
  if (!href) return null;
  return resolveUrl(baseUrl, href);
}

export function parsePencuriPlayers(html: string): PencuriPlayer[] {
  const $ = cheerio.load(html);
  const players: PencuriPlayer[] = [];
  $("li.zetaflix_player_option").each((_, el) => {
    const nume = $(el).attr("data-nume")?.trim();
    const post = $(el).attr("data-post")?.trim();
    const type = $(el).attr("data-type")?.trim();
    if (!nume || nume === "fake" || !post || !type) return;
    const host = $(el).find(".opt-titl").text().trim();
    const name = $(el).find(".opt-name").text().trim();
    const label = [name, host].filter(Boolean).join(" | ") || `Server ${nume}`;
    players.push({ post, nume, type, label });
  });
  return players;
}

export function parsePencuriEmbed(body: string, pageUrl: string): string | null {
  let html = body;
  try {
    const parsed = JSON.parse(body) as { embed_url?: unknown };
    if (typeof parsed.embed_url === "string") html = parsed.embed_url;
  } catch {
    // The player response is already HTML.
  }
  const $ = cheerio.load(html);
  const src = $("iframe").attr("src")?.trim();
  if (!src) return null;
  return resolveUrl(pageUrl, src);
}

export class PencuriScraper extends BaseProvider {
  readonly baseUrl = "https://pencurimoviesubmalay26.site";
  readonly supportedPrefix: Prefix[] = [
    Prefix.IMDB,
    Prefix.TMDB,
    Prefix.TVDB,
    Prefix.KISSKH,
    Prefix.ONETOUCHTV,
    Prefix.IDRAMA,
    Prefix.MKVDRAMA,
  ];

  async searchCatalog(
    _args: CatalogHandlerArgs,
    _config: UserConfig,
  ): Promise<MetaPreview[]> {
    throw new Error("Method not implemented.");
  }

  async getCatalog(
    _args: CatalogHandlerArgs,
    _config: UserConfig,
  ): Promise<MetaPreview[]> {
    throw new Error("Method not implemented.");
  }

  async getMeta(
    _content: ContentDetail,
    _type: ContentType,
  ): Promise<MetaDetail | null> {
    throw new Error("Method not implemented.");
  }

  async getStreams(
    content: ContentDetail,
    _config: UserConfig,
  ): Promise<Stream[]> {
    try {
      const { type, season, episode, id } = content;
      const streamKey = `streams:${type}:${this.name}:${id}:${season}:${episode}`;
      const cacheStreams = cache.get(streamKey);
      if (cacheStreams) return cacheStreams;
      const hit = await this.findHit(content);
      if (!hit) return [];
      let pageUrl = hit.url;
      if (type === "series") {
        const show = await this.fetchPage(hit.url, { referer: this.baseUrl });
        if (!show) return [];
        const episodeUrl = await this.findEpisodeUrl(
          show.text,
          hit.url,
          season || 1,
          episode || 1,
        );
        if (!episodeUrl) return [];
        pageUrl = episodeUrl;
      }
      this.logger.log(`GET page | ${pageUrl}`);
      const page = await this.fetchPage(pageUrl, { referer: hit.url });
      if (!page) return [];
      const players = parsePencuriPlayers(page.text);
      const formatTitle = formatStreamTitle(
        hit.title,
        content.year,
        season,
        episode,
      );
      const streams = (
        await Promise.all(
          players.map(async (player) => {
            const response = await this.fetchPage(
              `${this.baseUrl}/wp-admin/admin-ajax.php`,
              {
                referer: pageUrl,
                form: {
                  action: "zeta_player_ajax",
                  post: player.post,
                  nume: player.nume,
                  type: player.type,
                },
              },
            );
            if (!response) return null;
            const targetUrl = parsePencuriEmbed(response.text, pageUrl);
            if (!targetUrl) return null;
            return embedStream({
              displayName: this.displayName,
              providerName: this.name,
              formatTitle,
              label: player.label,
              targetUrl,
            });
          }),
        )
      ).filter((stream): stream is Stream => stream !== null);
      if (streams.length > 0) cache.set(streamKey, streams, TTL_MS.stream);
      return streams;
    } catch (error) {
      handleError(error, this.logger, `Fail to get ${content.title}`);
      return [];
    }
  }

  getSubtitles(_content: ContentDetail): Promise<Subtitle[]> {
    return Promise.resolve([]);
  }

  private async findEpisodeUrl(
    html: string,
    showUrl: string,
    season: number,
    episode: number,
  ): Promise<string | null> {
    const direct = parsePencuriEpisodes(html, this.baseUrl).find(
      (item) => item.season === season && item.episode === episode,
    );
    if (direct) return direct.url;
    const download = parsePencuriDownloadEpisodes(html, this.baseUrl).find(
      (item) => item.season === season && item.episode === episode,
    );
    if (!download) return null;
    const linkPage = await this.fetchPage(download.linkUrl, {
      referer: showUrl,
    });
    if (!linkPage) return null;
    return parsePencuriEpisodeUrl(linkPage.text, this.baseUrl);
  }

  private async findHit(content: ContentDetail): Promise<SiteHit | null> {
    const queries = [content.title];
    if (content.altTitle && content.altTitle !== content.title) {
      queries.push(content.altTitle);
    }
    const hits: SiteHit[] = [];
    for (const query of queries) {
      hits.push(...(await this.searchTitle(query)));
      const hit = pickSiteHit(hits, content);
      if (hit) return hit;
    }
    return null;
  }

  private async searchTitle(title: string): Promise<SiteHit[]> {
    const cacheKey = `search:${this.name}:${title}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;
    const url = `${this.baseUrl}/?s=${encodeURIComponent(title)}`;
    this.logger.log(`GET search | ${url}`);
    const page = await this.fetchPage(url, { referer: this.baseUrl });
    const hits = page ? parsePencuriSearch(page.text, this.baseUrl) : [];
    cache.set(cacheKey, hits, 2 * 60 * 60 * 1000);
    return hits;
  }

  private async fetchPage(
    url: string,
    init: { referer?: string; form?: Record<string, string> } = {},
  ): Promise<FetchedPage | null> {
    const identity = await this.browserIdentity();
    const page = await fetchText(url, {
      ...(init.referer ? { referer: init.referer } : {}),
      ...(init.form ? { form: init.form } : {}),
      ...(identity?.cookies ? { cookies: identity.cookies } : {}),
      ...(identity?.userAgent ? { userAgent: identity.userAgent } : {}),
    });
    if (!ENV.PENCURI_USE_FLARESOLVERR || !ENV.FLARESOLVERR_URL) return page;
    if (page && pencuriDocumentUsable(page.text, url)) return page;
    const solved = await this.fetchSolved(url, init.form);
    if (solved && (!page || pencuriDocumentUsable(solved.text, url))) {
      return solved;
    }
    return page ?? solved;
  }

  private async browserIdentity(): Promise<{
    cookies: string;
    userAgent?: string;
  } | null> {
    if (!ENV.PENCURI_USE_FLARESOLVERR || !ENV.FLARESOLVERR_URL) return null;
    const cached = readBrowserIdentity();
    if (cached) return cached;
    if (!warming) {
      warming = warmBrowser(this.baseUrl).finally(() => {
        warming = null;
      });
    }
    return warming;
  }

  private async fetchSolved(
    url: string,
    form?: Record<string, string>,
  ): Promise<FetchedPage | null> {
    const session = `${FLARE_SESSION}-${randomUUID()}`;
    this.logger.log(`FlareSolverr | ${url}`);
    try {
      const postData = form ? new URLSearchParams(form).toString() : undefined;
      const response = postData
        ? await postFlareSolverr(url, session, undefined, postData)
        : await getFlareSolverr(url, session);
      const html = response?.solution?.response;
      if (!html) return null;
      const cookies = response.solution?.cookies;
      const userAgent = response.solution?.userAgent;
      if (cookies?.length) cache.set("pencuri:cookies", cookies, TTL_MS.stream);
      if (userAgent) cache.set("pencuri:userAgent", userAgent, TTL_MS.stream);
      return {
        status: response.solution?.status || 200,
        text: textFromFlareSolverr(html),
        cookies: cookieHeader(cookies),
      };
    } finally {
      await destroySession(session).catch(() => undefined);
    }
  }
}

function readBrowserIdentity(): {
  cookies: string;
  userAgent?: string;
} | null {
  const cookies = cache.get("pencuri:cookies") as FlareSolverrCookie[] | null;
  const header = cookieHeader(cookies ?? undefined);
  if (!header) return null;
  const userAgent = cache.get("pencuri:userAgent") as string | null;
  if (!userAgent) return { cookies: header };
  return { cookies: header, userAgent };
}

async function warmBrowser(baseUrl: string): Promise<{
  cookies: string;
  userAgent?: string;
} | null> {
  const response = await getFlareSolverr(`${baseUrl}/`, FLARE_SESSION, 3);
  const cookies = response?.solution?.cookies;
  const header = cookieHeader(cookies);
  if (!header) return null;
  cache.set("pencuri:cookies", cookies, TTL_MS.stream);
  const userAgent = response?.solution?.userAgent;
  if (!userAgent) return { cookies: header };
  cache.set("pencuri:userAgent", userAgent, TTL_MS.stream);
  return { cookies: header, userAgent };
}
