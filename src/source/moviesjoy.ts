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
import { ContentDetail } from "./meta.js";
import { BaseProvider } from "./provider.js";
import {
  cleanSiteTitle,
  embedStream,
  fetchText,
  pickSiteHit,
  SiteHit,
  yearFromText,
} from "./html-fetch.js";

export interface MoviesjoyServer {
  name: string;
  url: string;
}

export function parseMoviesjoySearch(html: string): SiteHit[] {
  const $ = cheerio.load(html);
  const hits: SiteHit[] = [];
  const seen = new Set<string>();
  $(".film-detail").each((_, el) => {
    const link = $(el).find("h3.film-name a").first();
    const href = link.attr("href");
    const rawTitle = link.attr("title") || link.text();
    if (!href || !rawTitle) return;
    if (seen.has(href)) return;
    seen.add(href);
    const kind = $(el).find(".fdi-type").first().text().trim().toLowerCase();
    const type = href.includes("/series/") || kind === "tv" ? "series" : "movie";
    if (type === "movie" && !href.includes("/movie/")) return;
    if (type === "series" && !href.includes("/series/")) return;
    let year: number | undefined;
    $(el)
      .find(".fdi-item")
      .each((_, item) => {
        const text = $(item).text().trim();
        if (/^\d{4}$/.test(text)) year = Number(text);
      });
    const hit: SiteHit = {
      title: cleanSiteTitle(rawTitle),
      url: href,
      type,
    };
    const parsedYear = year ?? yearFromText(rawTitle);
    if (parsedYear) hit.year = parsedYear;
    hits.push(hit);
  });
  return hits;
}

export function extractMoviesjoyPlaylistUrl(html: string): string | null {
  const match = html.match(/const pl_url = '([^']+)'/);
  return match?.[1] ?? null;
}

export function parseMoviesjoyServers(html: string): MoviesjoyServer[] {
  const $ = cheerio.load(html);
  const servers: MoviesjoyServer[] = [];
  const seen = new Set<string>();
  $(".sv-item").each((_, el) => {
    const url = $(el).attr("data-id")?.trim();
    const name = $(el).attr("data-srv")?.trim() || $(el).text().trim();
    if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) return;
    seen.add(url);
    servers.push({ name, url });
  });
  return servers;
}

export class MoviesjoyScraper extends BaseProvider {
  readonly baseUrl = "https://moviesjoy.art";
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
      const pageUrl =
        type === "series"
          ? `${hit.url.replace(/\/$/, "")}/${season || 1}-${episode || 1}/`
          : hit.url;
      this.logger.log(`GET page | ${pageUrl}`);
      const page = await fetchText(pageUrl, { referer: this.baseUrl });
      if (!page) return [];
      const playlistUrl = extractMoviesjoyPlaylistUrl(page.text);
      if (!playlistUrl) return [];
      const serversPage = await fetchText(playlistUrl, { referer: pageUrl });
      if (!serversPage) return [];
      const servers = parseMoviesjoyServers(serversPage.text);
      const formatTitle = formatStreamTitle(
        hit.title,
        content.year,
        season,
        episode,
      );
      const streams = servers.map((server) =>
        embedStream({
          displayName: this.displayName,
          providerName: this.name,
          formatTitle,
          label: server.name,
          targetUrl: server.url,
        }),
      );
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
    const url = `${this.baseUrl}/search?keyword=${encodeURIComponent(title)}`;
    this.logger.log(`GET search | ${url}`);
    const page = await fetchText(url, { referer: this.baseUrl });
    const hits = page ? parseMoviesjoySearch(page.text) : [];
    cache.set(cacheKey, hits, 2 * 60 * 60 * 1000);
    return hits;
  }
}
