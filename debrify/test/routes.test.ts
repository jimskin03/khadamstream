import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encodeConfig } from "../src/config.js";
import { app } from "../src/server.js";

const LIST_HTML = `
<div id="main-content" class="main-content page archive">
  <div class="module-wrapper">
    <a href="/movies/featured-2024/" data-ptype="movies" title="Featured (2024)"></a>
  </div>
  <div class="module-wrapper">
    <a href="/movies/motor-city-2026/" data-ptype="movies" title="Motor City (2026)"></a>
  </div>
</div>`;

const SEARCH_HTML = `
<div class="display-page result">
  <div class="display-item">
    <a href="/movies/alpha-2026/" data-ptype="movies" title="Alpha (2026)"></a>
  </div>
</div>`;

const MOVIE_HTML = `
<div class="details-title"><h3>Motor City (2026)</h3></div>
<div class="details-desc"><p>A driver wants revenge.</p></div>
<li class="zetaflix_player_option" data-type="mv" data-post="1" data-nume="1">
  <span class="opt-titl">abyss</span><span class="opt-name">MalaySub</span>
</li>`;

const realFetch = globalThis.fetch;

beforeAll(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/wp-admin/admin-ajax.php")) {
      return new Response(
        JSON.stringify({ embed_url: '<iframe src="https://embed.example/play"></iframe>' }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.includes("motor-city-2026")) {
      return new Response(MOVIE_HTML, { status: 200 });
    }
    if (url.includes("s=")) return new Response(SEARCH_HTML, { status: 200 });
    if (url.includes("/movies/page/")) return new Response(LIST_HTML, { status: 200 });
    if (url.endsWith("/movies/")) return new Response(LIST_HTML, { status: 200 });
    return realFetch(input, init);
  }) as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = realFetch;
});

describe("stremio routes", () => {
  it("serves the catalog, search, meta, and embed streams", async () => {
    const catalog = await app.request("http://localhost/catalog/movie/pencuri-movies.json");
    expect(catalog.status).toBe(200);
    const catalogBody = (await catalog.json()) as { metas: { id: string; name: string }[] };
    expect(catalogBody.metas.map((meta) => meta.id)).toEqual(["pencuri:motor-city-2026"]);

    const search = await app.request(
      "http://localhost/catalog/movie/pencuri-search/search=alpha.json",
    );
    const searchBody = (await search.json()) as { metas: { name: string }[] };
    expect(searchBody.metas.map((meta) => meta.name)).toEqual(["Alpha"]);

    const meta = await app.request(
      "http://localhost/meta/movie/pencuri:motor-city-2026.json",
    );
    const metaBody = (await meta.json()) as { meta: { name: string; releaseInfo: string } };
    expect(metaBody.meta).toMatchObject({
      name: "Motor City",
      releaseInfo: "2026",
    });

    const encoded = encodeConfig({ tbKey: "secret-key" });
    const streams = await app.request(
      `http://localhost/${encoded}/stream/movie/pencuri:motor-city-2026.json`,
    );
    const streamBody = (await streams.json()) as {
      streams: { externalUrl?: string; url?: string }[];
    };
    expect(streamBody.streams[0]?.externalUrl).toBe("https://embed.example/play");
    expect(streams.headers.get("access-control-allow-origin")).toBe("*");
  });
});
