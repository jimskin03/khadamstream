import {
  CatalogHandlerArgs,
  ContentType,
  MetaDetail,
  MetaPreview,
  Stream,
  Subtitle,
} from "@stremio-addon/sdk";
import * as cheerio from "cheerio";
import { Prefix, UserConfig } from "../lib/manifest.js";
import { cache, TTL_MS } from "../utils/cache.js";
import { handleError } from "../utils/error.js";
import { formatStreamTitle } from "../utils/format.js";
import {
  cleanSiteTitle,
  embedStream,
  fetchText,
  pickSiteHit,
  resolveUrl,
  SiteHit,
  yearFromText,
} from "./html-fetch.js";
import { ContentDetail } from "./meta.js";
import { BaseProvider } from "./provider.js";

export interface M4uhdServer {
  name: string;
  token: string;
}

export function slugifyM4uhd(value: string): string {
  return value
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[–—]/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function parseM4uhdSearch(html: string, baseUrl: string): SiteHit[] {
  const $ = cheerio.load(html);
  const hits: SiteHit[] = [];
  const seen = new Set<string>();
  $(".movie-item").each((_, el) => {
    const link = $(el).find("a[href]").first();
    const href = link.attr("href");
    const rawTitle = link.attr("title") || "";
    if (!href || !rawTitle) return;
    const url = resolveUrl(baseUrl, href);
    if (seen.has(url)) return;
    if (!/watch-(movie|tv)/.test(href)) return;
    seen.add(url);
    const type = href.includes("watch-tv") ? "series" : "movie";
    const hit: SiteHit = {
      title: cleanSiteTitle(rawTitle),
      url,
      type,
    };
    const year =
      yearFromText(rawTitle) ?? yearFromText(href.replace(/\.html$/, ""));
    if (year) hit.year = year;
    hits.push(hit);
  });
  return hits;
}

export function csrfToken(html: string): string | null {
  const meta = html.match(/name="csrf-token" content="([^"]+)"/);
  if (meta?.[1]) return meta[1];
  const script = html.match(/_token:\s*'([^']+)'/);
  return script?.[1] ?? null;
}

export function parseM4uhdEpisodeId(
  html: string,
  season: number,
  episode: number,
): string | null {
  const $ = cheerio.load(html);
  const code = `S${season.toString().padStart(2, "0")}-E${episode
    .toString()
    .padStart(2, "0")}`;
  let found: string | null = null;
  $(".btn-episode").each((_, el) => {
    const title = $(el).attr("title") || $(el).text();
    if (!title.includes(code)) return;
    found = $(el).attr("idepisode") || null;
  });
  return found;
}

export function parseM4uhdServers(html: string): M4uhdServer[] {
  const $ = cheerio.load(html);
  const servers: M4uhdServer[] = [];
  const seen = new Set<string>();
  $(".server-item").each((_, el) => {
    const token = $(el).attr("data")?.trim();
    const name = $(el).text().trim();
    if (!token || seen.has(token)) return;
    seen.add(token);
    servers.push({ name: name || "Server", token });
  });
  return servers;
}

export function parseM4uhdPlayer(html: string, pageUrl: string): string | null {
  const $ = cheerio.load(html);
  const src = $("iframe").attr("src")?.trim();
  if (!src) return null;
  return resolveUrl(pageUrl, src);
}

export class M4uhdScraper extends BaseProvider {
  readonly baseUrl = "https://m4uhdfree.net";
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
      this.logger.log(`GET page | ${hit.url}`);
      const page = await fetchText(hit.url, { referer: `${this.baseUrl}/` });
      if (!page) return [];
      let serverHtml = page.text;
      let cookies = page.cookies;
      let referer = hit.url;
      if (type === "series") {
        const episodeId = parseM4uhdEpisodeId(
          page.text,
          season || 1,
          episode || 1,
        );
        const token = csrfToken(page.text);
        if (!episodeId || !token) return [];
        const episodePage = await fetchText(`${this.baseUrl}/ajaxtv`, {
          referer: hit.url,
          cookies,
          form: { idepisode: episodeId, _token: token },
        });
        if (!episodePage) return [];
        serverHtml = episodePage.text;
        cookies = episodePage.cookies || cookies;
      }
      let token = csrfToken(serverHtml);
      const servers = parseM4uhdServers(serverHtml);
      if (!token || servers.length === 0) return [];
      const formatTitle = formatStreamTitle(
        hit.title,
        content.year,
        season,
        episode,
      );
      const streams: Stream[] = [];
      // The player endpoint is tied to the Laravel session, so these stay serial.
      for (const server of servers) {
        const player = await fetchText(`${this.baseUrl}/ajax`, {
          referer,
          cookies,
          form: { m4u: server.token, _token: token },
        });
        if (!player) continue;
        const targetUrl = parseM4uhdPlayer(player.text, referer);
        if (!targetUrl) continue;
        if (player.cookies) cookies = player.cookies;
        const nextToken = csrfToken(player.text);
        if (nextToken) token = nextToken;
        streams.push(
          embedStream({
            displayName: this.displayName,
            providerName: this.name,
            formatTitle,
            label: server.name,
            targetUrl,
          }),
        );
      }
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
    const slug = slugifyM4uhd(title);
    if (!slug) return [];
    const url = `${this.baseUrl}/search/${encodeURIComponent(slug)}.html`;
    this.logger.log(`GET search | ${url}`);
    const page = await fetchText(url, { referer: `${this.baseUrl}/` });
    const hits = page ? parseM4uhdSearch(page.text, this.baseUrl) : [];
    cache.set(cacheKey, hits, 2 * 60 * 60 * 1000);
    return hits;
  }
}
