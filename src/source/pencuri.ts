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
        const show = await fetchText(hit.url, { referer: this.baseUrl });
        if (!show) return [];
        const episodes = parsePencuriEpisodes(show.text, this.baseUrl);
        const match = episodes.find(
          (item) =>
            item.season === (season || 1) && item.episode === (episode || 1),
        );
        if (!match) return [];
        pageUrl = match.url;
      }
      this.logger.log(`GET page | ${pageUrl}`);
      const page = await fetchText(pageUrl, { referer: hit.url });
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
            const response = await fetchText(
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
    const page = await fetchText(url, { referer: this.baseUrl });
    const hits = page ? parsePencuriSearch(page.text, this.baseUrl) : [];
    cache.set(cacheKey, hits, 2 * 60 * 60 * 1000);
    return hits;
  }
}
