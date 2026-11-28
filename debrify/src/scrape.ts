import * as cheerio from "cheerio";

export const SOURCE_ORIGIN = "https://pencurimoviesubmalay26.site";
export const CATALOG_PAGE_SIZE = 35;
export const ID_PREFIX = "pencuri";

const FILE_HOSTS = [
  "filekeeper.net",
  "1fichier.com",
  "buzzheavier.com",
  "1cloudfile.com",
  "fast-down.com",
  "dsvplay.com",
  "bysesukior.com",
];

const SKIP_HOSTS = [
  "palankyurok.com",
  "abyssplayer.com",
  "msmbot.club",
  "googleusercontent.com",
  "cloudflareinsights.com",
];

export interface MovieCard {
  id: string;
  slug: string;
  name: string;
  year: string;
  url: string;
  poster: string;
  quality: string;
}

export interface MovieDetail extends MovieCard {
  description: string;
  background: string;
  genres: string[];
  runtime: string;
  imdbRating: string;
  directors: string[];
  cast: string[];
}

export interface PlayerOption {
  post: string;
  nume: string;
  type: string;
  label: string;
}

export interface DownloadLink {
  url: string;
  quality: string;
}

export function movieId(slug: string): string {
  return `${ID_PREFIX}:${slug}`;
}

export function slugFromId(id: string): string | null {
  const decoded = decodeURIComponent(id);
  if (!decoded.startsWith(`${ID_PREFIX}:`)) return null;
  const slug = decoded.slice(ID_PREFIX.length + 1);
  return /^[a-z0-9-]+$/i.test(slug) ? slug : null;
}

export function splitTitle(raw: string): { name: string; year: string } {
  const title = decodeHtml(raw).replace(/\s+/g, " ").trim();
  const match = title.match(/^(.*)\((\d{4})\)\s*$/);
  if (!match?.[1] || !match[2]) return { name: title, year: "" };
  return { name: match[1].trim(), year: match[2] };
}

export function posterUrl(url: string, size = "w500"): string {
  if (!url) return "";
  return url.replace(/\/t\/p\/[^/]+\//, `/t/p/${size}/`);
}

export function parseMovieList(html: string, baseUrl = SOURCE_ORIGIN): MovieCard[] {
  const $ = cheerio.load(html);
  const archive = $("#main-content.archive .module-wrapper");
  const scope = archive.length > 0 ? archive.last() : $(".display-page.result");
  const cards: MovieCard[] = [];
  const seen = new Set<string>();
  scope.find("a[data-ptype='movies']").each((_, el) => {
    const href = $(el).attr("href");
    if (!href) return;
    const url = new URL(href, baseUrl).href;
    const slug = movieSlug(url);
    if (!slug || seen.has(slug)) return;
    seen.add(slug);
    const card = $(el).closest(".module-item, .display-item");
    const rawTitle =
      $(el).attr("title") ||
      card.find(".item-desc-title h3, h3").first().text() ||
      $(el).text();
    const { name, year } = splitTitle(rawTitle);
    if (!name) return;
    const dateYear = card.find(".item-date").first().text().trim();
    const img = card.find("img").first();
    const poster = img.attr("data-original") || img.attr("src") || "";
    const quality = card
      .find(".item-quality")
      .toArray()
      .map((node) => cleanText($(node).text()))
      .filter(Boolean)
      .join(" · ");
    cards.push({
      id: movieId(slug),
      slug,
      name,
      year: year || (/^\d{4}$/.test(dateYear) ? dateYear : ""),
      url,
      poster: posterUrl(poster),
      quality,
    });
  });
  return cards;
}

export function parseMovieDetail(
  html: string,
  pageUrl: string,
): MovieDetail | null {
  const $ = cheerio.load(html);
  const slug = movieSlug(pageUrl);
  if (!slug) return null;
  const rawTitle = $(".details-title h3").first().text();
  const { name, year } = splitTitle(rawTitle);
  if (!name) return null;
  const poster =
    $(".content-poster img").attr("src") ||
    $("img.poster-img").attr("src") ||
    "";
  const background =
    $(".splash-bg img").attr("src") || posterUrl(poster, "original");
  const description = $(".details-desc p")
    .first()
    .text()
    .replace(/\s+/g, " ")
    .replace(/\s*Original title:.*$/i, "")
    .trim();
  const ratingText = $(".data-imdb").first().text();
  const rating = ratingText.match(/(\d+(?:\.\d+)?)/)?.[1] ?? "";
  const runtime = $("[itemprop='duration']").first().text().replace(/\s+/g, " ").trim();
  const yearLink = $(".details-info a[href*='/release/']").first().text().trim();
  const genres = $(".details-genre a")
    .toArray()
    .map((el) => $(el).text().trim())
    .filter(Boolean);
  const directors = people($, "Director");
  const cast = people($, "Stars");
  const quality = $(".data-quality")
    .toArray()
    .map((el) => $(el).text().replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" · ");
  return {
    id: movieId(slug),
    slug,
    name,
    year: year || (/^\d{4}$/.test(yearLink) ? yearLink : ""),
    url: pageUrl,
    poster: posterUrl(poster),
    quality,
    description,
    background: posterUrl(background, "original"),
    genres,
    runtime,
    imdbRating: rating,
    directors,
    cast,
  };
}

export function parsePlayers(html: string): PlayerOption[] {
  const $ = cheerio.load(html);
  const players: PlayerOption[] = [];
  $("li.zetaflix_player_option").each((_, el) => {
    const nume = $(el).attr("data-nume")?.trim() ?? "";
    const post = $(el).attr("data-post")?.trim() ?? "";
    const type = $(el).attr("data-type")?.trim() ?? "";
    if (!nume || nume === "fake" || !post || !type) return;
    const host = $(el).find(".opt-titl").text().trim();
    const name = $(el).find(".opt-name").text().trim();
    const label = [name, host].filter(Boolean).join(" | ") || `Server ${nume}`;
    players.push({ post, nume, type, label });
  });
  return players;
}

export function parseEmbed(body: string, pageUrl: string): string | null {
  let html = body;
  try {
    const parsed = JSON.parse(body) as { embed_url?: unknown };
    if (typeof parsed.embed_url === "string") html = parsed.embed_url;
  } catch {
    // Player response is already HTML.
  }
  const src = cheerio.load(html)("iframe").attr("src")?.trim();
  if (!src) return null;
  return new URL(src, pageUrl).href;
}

export function parseDownloadLinks(
  html: string,
  baseUrl = SOURCE_ORIGIN,
): DownloadLink[] {
  const $ = cheerio.load(html);
  const links: DownloadLink[] = [];
  const seen = new Set<string>();
  $("#download tr, table.links-table tr").each((_, row) => {
    const href = $(row).find("a[href*='/links/']").attr("href");
    if (!href) return;
    const url = new URL(href, baseUrl).href;
    if (seen.has(url)) return;
    seen.add(url);
    const quality =
      $(row).find(".quality").text().replace(/\s+/g, " ").trim() || "Download";
    links.push({ url, quality });
  });
  return links.sort((a, b) => qualityRank(b.quality) - qualityRank(a.quality));
}

export function parseContinueUrl(html: string): string | null {
  const href = cheerio.load(html)("#continue-btn").attr("href")?.trim();
  if (!href || href.startsWith("javascript:")) return null;
  return new URL(href, SOURCE_ORIGIN).href;
}

export function parseHostUrls(html: string): string[] {
  const $ = cheerio.load(html);
  const found: string[] = [];
  const title = $("meta[name='og:title']").attr("content")?.trim() ?? "";
  if (/^https?:\/\//i.test(title)) found.push(title);
  const description = $("meta[name='og:description']").attr("content") ?? "";
  for (const part of description.split(/(?=https?:\/\/)/i)) {
    if (part.includes("...")) continue;
    const url = part.trim();
    if (/^https?:\/\//i.test(url)) found.push(url);
  }
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const candidate of found) {
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      continue;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
    const host = parsed.hostname.replace(/^www\./, "");
    if (SKIP_HOSTS.some((skip) => host.endsWith(skip))) continue;
    if (!FILE_HOSTS.some((fileHost) => host.endsWith(fileHost))) continue;
    const href = parsed.href;
    if (seen.has(href)) continue;
    seen.add(href);
    unique.push(href);
  }
  return unique.sort((a, b) => hostRank(a) - hostRank(b));
}

export function qualityRank(label: string): number {
  const match = label.match(/(\d{3,4})\s*p/i);
  return match?.[1] ? Number(match[1]) : 0;
}

function hostRank(url: string): number {
  const host = new URL(url).hostname;
  const index = FILE_HOSTS.findIndex((fileHost) => host.endsWith(fileHost));
  return index === -1 ? FILE_HOSTS.length : index;
}

function people(
  $: cheerio.CheerioAPI,
  label: "Director" | "Stars",
): string[] {
  const paragraph = $(".details-info p")
    .toArray()
    .find((el) => $(el).text().includes(`${label}:`));
  if (!paragraph) return [];
  return $(paragraph)
    .find("a")
    .toArray()
    .map((el) => $(el).text().trim())
    .filter(Boolean);
}

function movieSlug(url: string): string | null {
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    if (parts[0] !== "movies" || !parts[1]) return null;
    if (parts[1] === "page" || parts[1] === "feed") return null;
    return /^[a-z0-9-]+$/i.test(parts[1]) ? parts[1] : null;
  } catch {
    return null;
  }
}

function decodeHtml(value: string): string {
  return cheerio.load(`<textarea>${value}</textarea>`)("textarea").text();
}

function cleanText(value: string): string {
  return decodeHtml(value)
    .replace(/[\u200e\u200f\u202a-\u202e]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function catalogPage(skip: number | undefined): number {
  const offset = Number.isFinite(skip) && skip && skip > 0 ? skip : 0;
  return Math.floor(offset / CATALOG_PAGE_SIZE) + 1;
}

export function moviesUrl(page: number): string {
  if (page <= 1) return `${SOURCE_ORIGIN}/movies/`;
  return `${SOURCE_ORIGIN}/movies/page/${page}/`;
}

export function searchUrl(query: string, page: number): string {
  const search = new URLSearchParams({ s: query });
  if (page <= 1) return `${SOURCE_ORIGIN}/?${search.toString()}`;
  return `${SOURCE_ORIGIN}/page/${page}/?${search.toString()}`;
}

export function movieUrl(slug: string): string {
  return `${SOURCE_ORIGIN}/movies/${slug}/`;
}
