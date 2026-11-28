import { describe, expect, it } from "vitest";
import { UserConfig } from "../lib/manifest.js";
import { embedStream, pickSiteHit } from "./html-fetch.js";
import { ContentDetail } from "./meta.js";
import { M4uhdScraper } from "./m4uhd.js";
import { MoviesjoyScraper } from "./moviesjoy.js";
import { PencuriScraper } from "./pencuri.js";
import { Provider } from "./provider.js";
import { slugifyM4uhd } from "./m4uhd.js";
import {
  extractMoviesjoyPlaylistUrl,
  parseMoviesjoySearch,
  parseMoviesjoyServers,
} from "./moviesjoy.js";
import {
  csrfToken,
  parseM4uhdEpisodeId,
  parseM4uhdPlayer,
  parseM4uhdSearch,
  parseM4uhdServers,
} from "./m4uhd.js";
import {
  parsePencuriDownloadEpisodes,
  parsePencuriEmbed,
  parsePencuriEpisodeUrl,
  parsePencuriEpisodes,
  parsePencuriMovieDownloads,
  parsePencuriPlayers,
  parsePencuriSearch,
  parseTorboxFileUrls,
  pencuriDocumentUsable,
  textFromFlareSolverr,
} from "./pencuri.js";

const moviesjoySearch = `
<div class="flw-item">
  <div class="film-detail film-detail-fix">
    <h3 class="film-name"><a href="https://moviesjoy.art/movie/inception-06388/" title="Inception">Inception</a></h3>
    <div class="fd-infor"><span class="fdi-item">2010</span> <span class="float-right fdi-type">Movie</span></div>
  </div>
</div>
<div class="flw-item">
  <div class="film-detail">
    <h3 class="film-name"><a href="https://moviesjoy.art/series/breaking-bad-18349/" title="Breaking Bad">Breaking Bad</a></h3>
    <div class="fd-infor"><span class="fdi-item">SS 5</span> <span class="fdi-item">EPS 16</span> <span class="float-right fdi-type">TV</span></div>
  </div>
</div>`;

describe("moviesjoy parser", () => {
  it("reads movie and series search hits", () => {
    const hits = parseMoviesjoySearch(moviesjoySearch);
    expect(hits).toEqual([
      {
        title: "Inception",
        url: "https://moviesjoy.art/movie/inception-06388/",
        year: 2010,
        type: "movie",
      },
      {
        title: "Breaking Bad",
        url: "https://moviesjoy.art/series/breaking-bad-18349/",
        type: "series",
      },
    ]);
  });

  it("reads the playlist url and server embeds", () => {
    const playlist = extractMoviesjoyPlaylistUrl(
      "const pl_url = 'https://moviesjoy.art/ajax/ajax.php?vdkz=abc';",
    );
    expect(playlist).toBe("https://moviesjoy.art/ajax/ajax.php?vdkz=abc");
    const servers = parseMoviesjoyServers(`
      <a class="sv-item" data-srv="UpCloud" data-id="https://player.example/movie/1">UpCloud</a>
      <a class="sv-item" data-srv="Vidsrc" data-id="https://vidsrc.example/tt1">Vidsrc</a>
      <a class="sv-item" data-srv="Empty" data-id="">Empty</a>
    `);
    expect(servers.map((server) => server.name)).toEqual(["UpCloud", "Vidsrc"]);
  });
});

describe("m4uhd parser", () => {
  it("slugs a search the way the site does", () => {
    expect(slugifyM4uhd("Spider-Man: No Way Home")).toBe(
      "spider-man-no-way-home",
    );
  });

  it("reads search cards, episodes, servers, and the player iframe", () => {
    const html = `
      <div class="movie-grid">
        <div class="movie-item"><a href="watch-movie-inception-2010-22468.html" title="Inception (2010)"></a></div>
      </div>
      <a href="watch-movie-street-fighter-2026-306335.html" title="Street Fighter (2026)">sidebar</a>
      <meta name="csrf-token" content="token-1">
      <button class="btn-episode" idepisode="ei9" title="TVshow Breaking Bad Season S01-E01">S01-E01</button>
      <span class="server-item" data="abc">#NM</span>
    `;
    expect(parseM4uhdSearch(html, "https://m4uhdfree.net/")).toEqual([
      {
        title: "Inception",
        url: "https://m4uhdfree.net/watch-movie-inception-2010-22468.html",
        year: 2010,
        type: "movie",
      },
    ]);
    expect(csrfToken(html)).toBe("token-1");
    expect(parseM4uhdEpisodeId(html, 1, 1)).toBe("ei9");
    expect(parseM4uhdServers(html)[0]).toEqual({ name: "#NM", token: "abc" });
    expect(
      parseM4uhdPlayer(
        `<iframe src="https://player.example/play/1"></iframe>`,
        "https://m4uhdfree.net/watch-movie-inception-2010-22468.html",
      ),
    ).toBe("https://player.example/play/1");
  });
});

describe("pencuri parser", () => {
  it("reads search hits, episode slugs, players, and embeds", () => {
    const search = `
      <a href="https://pencurimoviesubmalay26.site/movies/inception-2010/" data-ptype="movies" title="Inception (2010)"></a>
      <a href="https://pencurimoviesubmalay26.site/tvshows/squid-game/" data-ptype="tvshows" title="Squid Game"></a>
    `;
    expect(
      parsePencuriSearch(search, "https://pencurimoviesubmalay26.site"),
    ).toEqual([
      {
        title: "Inception",
        url: "https://pencurimoviesubmalay26.site/movies/inception-2010/",
        year: 2010,
        type: "movie",
      },
      {
        title: "Squid Game",
        url: "https://pencurimoviesubmalay26.site/tvshows/squid-game/",
        type: "series",
      },
    ]);
    const episodes = parsePencuriEpisodes(
      `
        <a href="https://pencurimoviesubmalay26.site/episodes/squid-game-s01e01/">1</a>
        <a href="https://pencurimoviesubmalay26.site/episodes/fool-night-s1-ep2/">2</a>
        <a href="https://pencurimoviesubmalay26.site/episodes/squid-game-s3-e1/">3</a>
      `,
      "https://pencurimoviesubmalay26.site",
    );
    expect(episodes).toEqual([
      {
        url: "https://pencurimoviesubmalay26.site/episodes/squid-game-s01e01/",
        season: 1,
        episode: 1,
      },
      {
        url: "https://pencurimoviesubmalay26.site/episodes/fool-night-s1-ep2/",
        season: 1,
        episode: 2,
      },
      {
        url: "https://pencurimoviesubmalay26.site/episodes/squid-game-s3-e1/",
        season: 3,
        episode: 1,
      },
    ]);
    const players = parsePencuriPlayers(`
      <li class="zetaflix_player_option" data-type="mv" data-post="118558" data-nume="1">
        <span class="opt-titl">netu</span><span class="opt-name">MalaySub</span>
      </li>
      <li class="zetaflix_player_option" data-type="mv" data-post="118558" data-nume="fake"></li>
    `);
    expect(players).toEqual([
      { post: "118558", nume: "1", type: "mv", label: "MalaySub | netu" },
    ]);
    expect(
      parsePencuriEmbed(
        JSON.stringify({
          embed_url:
            '<iframe src="https://netu.example/f/abc"></iframe>',
        }),
        "https://pencurimoviesubmalay26.site/movies/inception-2010/",
      ),
    ).toBe("https://netu.example/f/abc");
  });

  it("reads series episodes from the show download table", () => {
    const episodes = parsePencuriDownloadEpisodes(
      `
        <div class="season-links-wrapper" data-season="1">
          <table>
            <tbody>
              <tr class="episode-title-row"><td><strong>EP1 - Squid Game S1 E1</strong></td></tr>
              <tr><td><a href="https://pencurimoviesubmalay26.site/links/dc-1/">Download</a></td></tr>
              <tr><td><a href="https://pencurimoviesubmalay26.site/links/dc-1-720/">Download</a></td></tr>
              <tr class="episode-title-row"><td><strong>EP2 - Squid Game S1 E2</strong></td></tr>
              <tr><td><a href="/links/dc-2/">Download</a></td></tr>
            </tbody>
          </table>
        </div>
      `,
      "https://pencurimoviesubmalay26.site",
    );
    expect(episodes).toEqual([
      {
        season: 1,
        episode: 1,
        linkUrl: "https://pencurimoviesubmalay26.site/links/dc-1/",
      },
      {
        season: 1,
        episode: 2,
        linkUrl: "https://pencurimoviesubmalay26.site/links/dc-2/",
      },
    ]);
    expect(
      parsePencuriEpisodeUrl(
        `<a class="prev-lnk" href="https://pencurimoviesubmalay26.site/episodes/squid-game-s01e01/">Squid Game</a>`,
        "https://pencurimoviesubmalay26.site",
      ),
    ).toBe("https://pencurimoviesubmalay26.site/episodes/squid-game-s01e01/");
  });

  it("reads movie downloads and keeps only TorBox file hosts", () => {
    expect(
      parsePencuriMovieDownloads(
        `
          <table id="download">
            <tr><td><a href="/links/low/">Download</a></td><td><span class="quality">MalaySub 720p</span></td></tr>
            <tr><td><a href="https://pencurimoviesubmalay26.site/links/high/">Download</a></td><td><span class="quality">WEB-DL 1080p</span></td></tr>
          </table>
        `,
        "https://pencurimoviesubmalay26.site",
      ),
    ).toEqual([
      {
        url: "https://pencurimoviesubmalay26.site/links/high/",
        quality: "WEB-DL 1080p",
      },
      {
        url: "https://pencurimoviesubmalay26.site/links/low/",
        quality: "MalaySub 720p",
      },
    ]);
    expect(
      parseTorboxFileUrls(`
        <meta name="og:title" content="https://playerx.rpmstream.online/#dipgw">
        <meta name="og:description" content="https://playerx.upns.online/#pucgi1https://1cloudfile.com/29fvUhttps://buzzheavier.com/3w98j4wiyqvohttps://1fichier.com/?jhc2vpm49reb9o5hdcbmhttps://dosya.co/cut...">
      `),
    ).toEqual([
      "https://1fichier.com/?jhc2vpm49reb9o5hdcbm",
      "https://buzzheavier.com/3w98j4wiyqvo",
    ]);
  });

  it("treats ad and challenge shells as unusable", () => {
    expect(
      pencuriDocumentUsable(
        "<html><body>Advertisement</body></html>",
        "https://pencurimoviesubmalay26.site/movies/inception-2010/",
      ),
    ).toBe(false);
    expect(
      pencuriDocumentUsable(
        `<li class="zetaflix_player_option" data-post="1" data-nume="1"></li>`,
        "https://pencurimoviesubmalay26.site/movies/inception-2010/",
      ),
    ).toBe(true);
    expect(
      pencuriDocumentUsable(
        JSON.stringify({ embed_url: "<iframe src=\"https://player.example/e/1\"></iframe>" }),
        "https://pencurimoviesubmalay26.site/wp-admin/admin-ajax.php",
      ),
    ).toBe(true);
    expect(
      textFromFlareSolverr(
        `<html><body><pre>${JSON.stringify({
          embed_url: "<iframe src=\"https://player.example/e/1\"></iframe>",
        })}</pre></body></html>`,
      ),
    ).toContain("embed_url");
  });
});

describe("site matching", () => {
  it("keeps the title whose year matches", () => {
    const hit = pickSiteHit(
      [
        {
          title: "Inception",
          url: "https://example/old",
          year: 2005,
          type: "movie",
        },
        {
          title: "Inception",
          url: "https://example/new",
          year: 2010,
          type: "movie",
        },
      ],
      { title: "Inception", year: 2010, type: "movie" },
    );
    expect(hit?.url).toBe("https://example/new");
  });

  it("marks embed pages as external streams", () => {
    const stream = embedStream({
      displayName: "khadamstream\nmoviesjoy",
      providerName: "moviesjoy",
      formatTitle: "Inception 2010",
      label: "UpCloud",
      targetUrl: "https://player.example/movie/1",
    });
    expect(stream.externalUrl).toBe("https://player.example/movie/1");
    expect(stream.url).toBeUndefined();
    const direct = embedStream({
      displayName: "khadamstream\nmoviesjoy",
      providerName: "moviesjoy",
      formatTitle: "Inception 2010",
      label: "File",
      targetUrl: "https://cdn.example/movie.m3u8",
    });
    expect(direct.url).toBe("https://cdn.example/movie.m3u8");
  });
});

const liveConfig: UserConfig = {
  catalogs: [],
  catalog: [],
  stream: [],
  nsfw: false,
  info: false,
  poster: "rpdb",
  tbKey: "",
  mfpUrl: "",
  mfpPass: "",
  email: "",
  ip: "",
};

function detail(
  title: string,
  type: "movie" | "series",
  year: number,
  season?: number,
  episode?: number,
): ContentDetail {
  const content: ContentDetail = {
    id: `live:${title}`,
    title,
    year,
    type,
  };
  if (season) content.season = season;
  if (episode) content.episode = episode;
  return content;
}

describe.skipIf(!process.env.LIVE_SOURCES)("live sources", () => {
  it(
    "loads moviesjoy, m4uhd, and pencuri servers",
    async () => {
      const moviesjoy = new MoviesjoyScraper(Provider.MOVIESJOY);
      const m4uhd = new M4uhdScraper(Provider.M4UHD);
      const pencuri = new PencuriScraper(Provider.PENCURI);
      const [movieJoy, seriesJoy, movieM4, seriesM4, moviePc, seriesPc] =
        await Promise.all([
          moviesjoy.getStreams(detail("Inception", "movie", 2010), liveConfig),
          moviesjoy.getStreams(
            detail("Breaking Bad", "series", 2008, 1, 1),
            liveConfig,
          ),
          m4uhd.getStreams(detail("Inception", "movie", 2010), liveConfig),
          m4uhd.getStreams(
            detail("Breaking Bad", "series", 2008, 1, 1),
            liveConfig,
          ),
          pencuri.getStreams(detail("Inception", "movie", 2010), liveConfig),
          pencuri.getStreams(
            detail("Squid Game", "series", 2021, 1, 1),
            liveConfig,
          ),
        ]);
      for (const streams of [
        movieJoy,
        seriesJoy,
        movieM4,
        seriesM4,
        moviePc,
        seriesPc,
      ]) {
        expect(streams.length).toBeGreaterThan(0);
        for (const stream of streams) {
          const target = stream.url || stream.externalUrl;
          expect(target).toMatch(/^https?:\/\//);
        }
      }
    },
    120000,
  );
});
