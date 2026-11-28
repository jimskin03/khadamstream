import { describe, expect, it } from "vitest";
import { decodeConfig, encodeConfig } from "../src/config.js";
import { parseExtra } from "../src/addon.js";
import {
  catalogPage,
  CATALOG_PAGE_SIZE,
  parseContinueUrl,
  parseDownloadLinks,
  parseEmbed,
  parseHostUrls,
  parseMovieDetail,
  parseMovieList,
  parsePlayers,
  SOURCE_ORIGIN,
} from "../src/scrape.js";

const LIST_HTML = `
<div id="main-content" class="main-content page archive">
  <div class="module-wrapper">
    <a href="/movies/featured-2024/" data-ptype="movies" title="Featured (2024)"></a>
  </div>
  <div class="module-wrapper">
    <div class="module-item">
      <a href="https://pencurimoviesubmalay26.site/movies/motor-city-2026/" data-ptype="movies" title="Motor City (2026)">
        <img src="https://image.tmdb.org/t/p/w185/poster.jpg" alt="Motor City (2026)">
      </a>
      <h3>Motor City (2026)</h3>
      <span class="item-quality"> MalaySub </span>
    </div>
    <div class="module-item">
      <a href="https://pencurimoviesubmalay26.site/movies/page/2/" data-ptype="movies" title="Page"></a>
    </div>
    <div class="module-item">
      <a href="/movies/alpha-2026/" data-ptype="movies" title="Alpha (2026)">
        <img data-original="https://image.tmdb.org/t/p/w185/alpha.jpg">
      </a>
    </div>
  </div>
</div>`;

const SEARCH_HTML = `
<div class="display-page result">
  <div class="display-item">
    <a href="/movies/motor-city-2026/" data-ptype="movies" title="Motor City (2026)"></a>
    <img data-original="https://image.tmdb.org/t/p/w185/search.jpg">
    <span class="item-date">2026</span>
  </div>
  <div class="display-item">
    <a href="/tvshows/squid-game/" data-ptype="tvshows" title="Squid Game"></a>
  </div>
</div>`;

const MOVIE_HTML = `
<div class="splash-bg"><img src="https://image.tmdb.org/t/p/original/back.jpg"></div>
<div class="content-poster"><img class="poster-img" src="https://image.tmdb.org/t/p/w185/poster.jpg"></div>
<div class="details-title"><h3>Motor City (2026)</h3></div>
<div class="details-data">
  <span class="data-quality">MalaySub</span>
  <span class="data-imdb">IMDb: 5.8</span>
  <span itemprop="duration">104 min</span>
</div>
<div class="details-genre"><a>Action</a>, <a>Thriller</a></div>
<div class="details-desc"><p>A driver wants revenge. Original title: Motor City (2026)</p></div>
<div class="details-info">
  <p><strong>Director:</strong><a>Potsy Ponciroli</a></p>
  <p><strong>Stars:</strong><a>Alan Ritchson</a>, <a>Shailene Woodley</a></p>
  <p><strong>Year:</strong><a href="https://pencurimoviesubmalay26.site/release/2026/">2026</a></p>
</div>
<ul>
  <li class="zetaflix_player_option" data-type="mv" data-post="183090" data-nume="1">
    <span class="opt-titl">abyss</span><span class="opt-name">MalaySub</span>
  </li>
  <li class="zetaflix_player_option" data-type="mv" data-post="183090" data-nume="fake">
    <span class="opt-name">Skip</span>
  </li>
</ul>
<table id="download">
  <tr><td><a href="/links/low/">Download</a></td><td><span class="quality">MalaySub 720p</span></td></tr>
  <tr><td><a href="/links/high/">Download</a></td><td><span class="quality">MalaySub 1080p</span></td></tr>
</table>`;

describe("movie list", () => {
  it("reads the primary archive module and skips paging links", () => {
    const cards = parseMovieList(LIST_HTML);
    expect(cards.map((card) => card.slug)).toEqual([
      "motor-city-2026",
      "alpha-2026",
    ]);
    expect(cards[0]).toMatchObject({
      id: "pencuri:motor-city-2026",
      name: "Motor City",
      year: "2026",
      poster: "https://image.tmdb.org/t/p/w500/poster.jpg",
      quality: "MalaySub",
    });
    expect(cards[1]?.poster).toBe("https://image.tmdb.org/t/p/w500/alpha.jpg");
  });

  it("reads search results and ignores series", () => {
    const cards = parseMovieList(SEARCH_HTML);
    expect(cards).toHaveLength(1);
    expect(cards[0]?.year).toBe("2026");
  });
});

describe("movie page", () => {
  it("reads metadata, players, and download links", () => {
    const detail = parseMovieDetail(
      MOVIE_HTML,
      `${SOURCE_ORIGIN}/movies/motor-city-2026/`,
    );
    expect(detail).toMatchObject({
      name: "Motor City",
      year: "2026",
      description: "A driver wants revenge.",
      genres: ["Action", "Thriller"],
      runtime: "104 min",
      imdbRating: "5.8",
      directors: ["Potsy Ponciroli"],
      cast: ["Alan Ritchson", "Shailene Woodley"],
      background: "https://image.tmdb.org/t/p/original/back.jpg",
    });
    expect(parsePlayers(MOVIE_HTML)).toEqual([
      { post: "183090", nume: "1", type: "mv", label: "MalaySub | abyss" },
    ]);
    expect(parseDownloadLinks(MOVIE_HTML).map((link) => link.quality)).toEqual([
      "MalaySub 1080p",
      "MalaySub 720p",
    ]);
    expect(
      parseEmbed(
        JSON.stringify({
          embed_url: '<iframe src="https://abyss.example/embed"></iframe>',
        }),
        `${SOURCE_ORIGIN}/movies/motor-city-2026/`,
      ),
    ).toBe("https://abyss.example/embed");
  });
});

describe("download gate", () => {
  it("keeps file-host links and drops truncated or player urls", () => {
    const html = `
      <a id="continue-btn" href="https://getlink.msmbot.club/abc">Continue</a>
      <meta name="og:title" content="https://filekeeper.net/file/Movie.mp4">
      <meta name="og:description" content="https://1fichier.com/?abc123https://player.abyssplayer.com/embedhttps://buzzheavier.com/file1https://1cloudfile.com/cut...">
    `;
    expect(parseContinueUrl(html)).toBe("https://getlink.msmbot.club/abc");
    expect(parseHostUrls(html)).toEqual([
      "https://filekeeper.net/file/Movie.mp4",
      "https://1fichier.com/?abc123",
      "https://buzzheavier.com/file1",
    ]);
  });
});

describe("config", () => {
  it("round-trips the TorBox key and treats an empty key as no config", () => {
    expect(encodeConfig({ tbKey: "  " })).toBe("");
    const encoded = encodeConfig({ tbKey: "secret-key" });
    expect(encoded).not.toContain("secret-key");
    expect(decodeConfig(encoded)).toEqual({ tbKey: "secret-key" });
    expect(decodeConfig("not-base64")).toEqual({ tbKey: "" });
    expect(parseExtra("search=motor%20city&skip=68")).toEqual({
      search: "motor city",
      skip: "68",
    });
    expect(catalogPage(0)).toBe(1);
    expect(catalogPage(CATALOG_PAGE_SIZE)).toBe(2);
  });
});
