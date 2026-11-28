import { createHash } from "node:crypto";
import { AddonConfig } from "./config.js";
import { cacheGet, cacheSet, TTL } from "./cache.js";
import { fetchText } from "./http.js";
import {
  catalogPage,
  DownloadLink,
  ID_PREFIX,
  movieUrl,
  moviesUrl,
  parseContinueUrl,
  parseDownloadLinks,
  parseEmbed,
  parseHostUrls,
  parseMovieDetail,
  parseMovieList,
  parsePlayers,
  PlayerOption,
  searchUrl,
  slugFromId,
  SOURCE_ORIGIN,
} from "./scrape.js";
import { torboxStreamUrl } from "./torbox.js";

export interface MetaPreview {
  id: string;
  type: "movie";
  name: string;
  poster: string;
  description: string;
  releaseInfo: string;
}

export interface MetaDetail extends MetaPreview {
  background: string;
  genres: string[];
  runtime: string;
  imdbRating: string;
  director: string[];
  cast: string[];
}

export interface Stream {
  name: string;
  title: string;
  description: string;
  url?: string;
  externalUrl?: string;
  behaviorHints: {
    notWebReady: boolean;
    bingeGroup: string;
    filename: string;
  };
}

const DIRECT_MEDIA = /\.(m3u8|mp4|mkv)(\?|$)/i;

export function manifest() {
  return {
    id: "com.debrify.pencuri",
    version: "0.1.0",
    name: "Debrify Pencuri",
    description:
      "Movie catalog from Pencuri Movie Submalay. Add a TorBox API key to play file-host links through your TorBox account.",
    logo: `${SOURCE_ORIGIN}/wp-content/uploads/2025/03/imageedit_9_7132851615.png`,
    resources: [
      "catalog",
      "meta",
      {
        name: "stream",
        types: ["movie"],
        idPrefixes: [ID_PREFIX],
      },
    ],
    types: ["movie"],
    idPrefixes: [ID_PREFIX],
    catalogs: [
      {
        type: "movie",
        id: "pencuri-movies",
        name: "Pencuri Movies",
        extra: [{ name: "skip", isRequired: false }],
      },
      {
        type: "movie",
        id: "pencuri-search",
        name: "Pencuri Search",
        extra: [
          { name: "search", isRequired: true },
          { name: "skip", isRequired: false },
        ],
      },
    ],
    behaviorHints: {
      adult: false,
      p2p: false,
      configurable: true,
      configurationRequired: false,
    },
  };
}

export function parseExtra(extra: string | undefined): Record<string, string> {
  if (!extra) return {};
  const out: Record<string, string> = {};
  for (const part of decodeURIComponent(extra).split("&")) {
    const index = part.indexOf("=");
    if (index <= 0) continue;
    const key = part.slice(0, index);
    out[key] = part.slice(index + 1);
  }
  return out;
}

export async function getCatalog(
  catalogId: string,
  extra: string | undefined,
): Promise<MetaPreview[]> {
  const query = parseExtra(extra);
  const skip = Number(query["skip"] ?? "0");
  const page = catalogPage(Number.isFinite(skip) ? skip : 0);
  if (catalogId === "pencuri-search") {
    const search = query["search"]?.trim() ?? "";
    if (!search) return [];
    return loadCards(searchUrl(search, page), `search:${search}:${page}`);
  }
  if (catalogId !== "pencuri-movies") return [];
  return loadCards(moviesUrl(page), `movies:${page}`);
}

export async function getMeta(id: string): Promise<MetaDetail | null> {
  const slug = slugFromId(id);
  if (!slug) return null;
  const cacheKey = `meta:${slug}`;
  const cached = cacheGet<MetaDetail>(cacheKey);
  if (cached) return cached;
  const pageUrl = movieUrl(slug);
  const html = await fetchText(pageUrl, { referer: SOURCE_ORIGIN });
  if (!html) return null;
  const detail = parseMovieDetail(html, pageUrl);
  if (!detail) return null;
  const meta: MetaDetail = {
    id: detail.id,
    type: "movie",
    name: detail.name,
    poster: detail.poster,
    description: detail.description || detail.quality,
    releaseInfo: detail.year,
    background: detail.background,
    genres: detail.genres,
    runtime: detail.runtime,
    imdbRating: detail.imdbRating,
    director: detail.directors,
    cast: detail.cast,
  };
  cacheSet(cacheKey, meta, TTL.meta);
  return meta;
}

export async function getStreams(
  id: string,
  config: AddonConfig,
  clientIp: string,
): Promise<Stream[]> {
  const slug = slugFromId(id);
  if (!slug) return [];
  const cacheKey = `streams:${slug}:${keyTag(config.tbKey)}:${clientIp}`;
  const cached = cacheGet<Stream[]>(cacheKey);
  if (cached) return cached;
  const pageUrl = movieUrl(slug);
  const html = await fetchText(pageUrl, { referer: SOURCE_ORIGIN });
  if (!html) return [];
  const detail = parseMovieDetail(html, pageUrl);
  const title = detail
    ? [detail.name, detail.year].filter(Boolean).join(" ")
    : slug;
  const [embeds, debrid] = await Promise.all([
    embedStreams(html, pageUrl, title),
    config.tbKey
      ? torboxStreams(html, pageUrl, title, config.tbKey, clientIp)
      : Promise.resolve([]),
  ]);
  const streams = [...debrid, ...embeds];
  if (streams.length > 0) cacheSet(cacheKey, streams, TTL.stream);
  return streams;
}

async function loadCards(url: string, cacheKey: string): Promise<MetaPreview[]> {
  const cached = cacheGet<MetaPreview[]>(cacheKey);
  if (cached) return cached;
  const html = await fetchText(url, { referer: SOURCE_ORIGIN });
  if (!html) return [];
  const metas = parseMovieList(html).map(toPreview);
  cacheSet(cacheKey, metas, TTL.page);
  return metas;
}

function toPreview(card: {
  id: string;
  name: string;
  poster: string;
  quality: string;
  year: string;
}): MetaPreview {
  return {
    id: card.id,
    type: "movie",
    name: card.name,
    poster: card.poster,
    description: card.quality,
    releaseInfo: card.year,
  };
}

async function embedStreams(
  html: string,
  pageUrl: string,
  title: string,
): Promise<Stream[]> {
  const players = parsePlayers(html);
  const resolved = await mapLimit(players, 6, (player) =>
    resolvePlayer(player, pageUrl),
  );
  return resolved.flatMap((item) => {
    if (!item) return [];
    return [streamFromTarget(title, item.label, item.target)];
  });
}

async function resolvePlayer(
  player: PlayerOption,
  pageUrl: string,
): Promise<{ label: string; target: string } | null> {
  const body = await fetchText(`${SOURCE_ORIGIN}/wp-admin/admin-ajax.php`, {
    referer: pageUrl,
    form: {
      action: "zeta_player_ajax",
      post: player.post,
      nume: player.nume,
      type: player.type,
    },
  });
  if (!body) return null;
  const target = parseEmbed(body, pageUrl);
  if (!target) return null;
  return { label: player.label, target };
}

async function torboxStreams(
  html: string,
  pageUrl: string,
  title: string,
  tbKey: string,
  clientIp: string,
): Promise<Stream[]> {
  const downloads = parseDownloadLinks(html).slice(0, 2);
  const resolved = await mapLimit(downloads, 2, (link) =>
    resolveTorboxLink(link, pageUrl, tbKey, clientIp),
  );
  return resolved.flatMap((item) => {
    if (!item) return [];
    const label = `${item.quality} · ${item.host}`;
    return [streamFromTarget(title, label, item.url, "TorBox")];
  });
}

async function resolveTorboxLink(
  link: DownloadLink,
  pageUrl: string,
  tbKey: string,
  clientIp: string,
): Promise<{ quality: string; host: string; url: string } | null> {
  const gate = await fetchText(link.url, { referer: pageUrl });
  if (!gate) return null;
  const continueUrl = parseContinueUrl(gate);
  if (!continueUrl) return null;
  const hostPage = await fetchText(continueUrl, { referer: link.url });
  if (!hostPage) return null;
  const fileUrls = parseHostUrls(hostPage);
  for (const fileUrl of fileUrls) {
    const streamUrl = await torboxStreamUrl(fileUrl, tbKey, clientIp);
    if (!streamUrl) continue;
    return {
      quality: link.quality,
      host: new URL(fileUrl).hostname.replace(/^www\./, ""),
      url: streamUrl,
    };
  }
  return null;
}

function streamFromTarget(
  title: string,
  label: string,
  target: string,
  group = "Embed",
): Stream {
  const direct = group === "TorBox" || DIRECT_MEDIA.test(target);
  const stream: Stream = {
    name: `Pencuri\n${group}`,
    title: `${title}\n${label}`,
    description: `${title}\n${label}`,
    behaviorHints: {
      notWebReady: !direct,
      bingeGroup: `pencuri-${group}-${label}`,
      filename: `${title} ${label}`.replace(/[^\w.\- ()[\]]+/g, ""),
    },
  };
  if (direct) stream.url = target;
  else stream.externalUrl = target;
  return stream;
}

function keyTag(tbKey: string): string {
  if (!tbKey) return "embed";
  return createHash("sha256").update(tbKey).digest("hex").slice(0, 12);
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) {
        const index = next;
        next += 1;
        const item = items[index];
        if (item === undefined) return;
        results[index] = await fn(item);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

