import { pathToFileURL } from "node:url";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { getCatalog, getMeta, getStreams, manifest } from "./addon.js";
import { decodeConfig } from "./config.js";
import { configurePage } from "./page.js";
import { checkTorboxKey } from "./torbox.js";

const app = new Hono();

app.use(
  "*",
  cors({
    origin: "*",
    allowMethods: ["GET", "POST", "OPTIONS"],
  }),
);

app.get("/", (c) => c.redirect("/configure"));
app.get("/configure", (c) => c.html(configurePage()));
app.get("/manifest.json", (c) => c.json(manifest()));
app.get("/catalog/:type/:id", (c) =>
  catalog(required(c.req.param("type")), stripJson(required(c.req.param("id")))),
);
app.get("/catalog/:type/:id/:extra", (c) =>
  catalog(
    required(c.req.param("type")),
    stripJson(required(c.req.param("id"))),
    stripJson(required(c.req.param("extra"))),
  ),
);
app.get("/meta/:type/:id", async (c) => {
  if (c.req.param("type") !== "movie") return c.json({ meta: null });
  return c.json({ meta: await getMeta(stripJson(required(c.req.param("id")))) });
});
app.get("/stream/:type/:id", async (c) => {
  if (c.req.param("type") !== "movie") return c.json({ streams: [] });
  return c.json({
    streams: await getStreams(
      stripJson(required(c.req.param("id"))),
      { tbKey: "" },
      clientIp(c),
    ),
  });
});

app.get("/:config/configure", (c) => c.html(configurePage()));
app.get("/:config/manifest.json", (c) => {
  decodeConfig(c.req.param("config"));
  return c.json(manifest());
});
app.get("/:config/catalog/:type/:id", (c) =>
  catalog(required(c.req.param("type")), stripJson(required(c.req.param("id")))),
);
app.get("/:config/catalog/:type/:id/:extra", (c) =>
  catalog(
    required(c.req.param("type")),
    stripJson(required(c.req.param("id"))),
    stripJson(required(c.req.param("extra"))),
  ),
);
app.get("/:config/meta/:type/:id", async (c) => {
  if (c.req.param("type") !== "movie") return c.json({ meta: null });
  return c.json({ meta: await getMeta(stripJson(required(c.req.param("id")))) });
});
app.get("/:config/stream/:type/:id", async (c) => {
  if (c.req.param("type") !== "movie") return c.json({ streams: [] });
  const config = decodeConfig(c.req.param("config"));
  return c.json({
    streams: await getStreams(
      stripJson(required(c.req.param("id"))),
      config,
      clientIp(c),
    ),
  });
});

app.post("/api/torbox/check", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { tbKey?: unknown };
  const tbKey = typeof body.tbKey === "string" ? body.tbKey : "";
  const result = await checkTorboxKey(tbKey);
  return c.json(result, result.ok ? 200 : 400);
});

function required(value: string | undefined): string {
  return value ?? "";
}

function stripJson(value: string): string {
  return value.endsWith(".json") ? value.slice(0, -".json".length) : value;
}

function catalog(type: string, id: string, extra?: string | undefined) {
  if (type !== "movie") return Response.json({ metas: [] });
  return getCatalog(id, extra).then((metas) => Response.json({ metas }));
}

function clientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  return c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "";
}

const port = Number(process.env["PORT"] ?? 55914);
const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  serve({ fetch: app.fetch, port }, () => {
    console.log(`Debrify Pencuri listening on http://localhost:${port}/configure`);
  });
}

export { app };
