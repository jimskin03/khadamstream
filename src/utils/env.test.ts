import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.js";

const required = { TMDB_API_KEY: "test-key" };

describe("parseEnv", () => {
  it("uses defaults when optional keys are blank", () => {
    const parsed = parseEnv({
      ...required,
      PORT: "",
      LOG_LEVEL: " ",
      WARM_CACHE: "",
      MIN_MATCHING_SCORE: "",
      CACHE_SIZE_MB: "",
      DOMAIN: "",
      JOB_CRON: "",
      MKVDRAMA_URL: "",
      UMAMI_URL: "",
      NTFY_URL: "",
      UMAMI_ENABLED: "",
      KISSKH_URLS: "",
      MATCH_IGNORES: "",
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.DISPLAY_NAME).toBe("cryptgregstream");
    expect(parsed.data.PORT).toBe(55913);
    expect(parsed.data.LOG_LEVEL).toBe("INFO");
    expect(parsed.data.WARM_CACHE).toBe(true);
    expect(parsed.data.MIN_MATCHING_SCORE).toBe(75);
    expect(parsed.data.CACHE_SIZE_MB).toBe(100);
    expect(parsed.data.DOMAIN).toBe("localhost");
    expect(parsed.data.JOB_CRON).toBe("*/30 * * * * *");
    expect(parsed.data.MKVDRAMA_URL).toBe("https://mkvdrama.net");
    expect(parsed.data.UMAMI_URL).toBe("");
    expect(parsed.data.NTFY_URL).toBe("");
    expect(parsed.data.UMAMI_ENABLED).toBe(false);
    expect(parsed.data.KISSKH_URLS).toEqual([
      "https://kisskh.co",
      "https://kisskh.do",
    ]);
    expect(parsed.data.MATCH_IGNORES).toEqual([
      "uncut",
      "uncut version",
      "uncut ver.",
    ]);
  });

  it("keeps explicit values", () => {
    const parsed = parseEnv({
      ...required,
      PORT: "8080",
      LOG_LEVEL: "DEBUG",
      KISSKH_URLS: '["https://kisskh.example"]',
      MATCH_IGNORES: '["uncut","special"]',
      UMAMI_URL: "https://umami.example",
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.PORT).toBe(8080);
    expect(parsed.data.LOG_LEVEL).toBe("DEBUG");
    expect(parsed.data.KISSKH_URLS).toEqual(["https://kisskh.example"]);
    expect(parsed.data.MATCH_IGNORES).toEqual(["uncut", "special"]);
    expect(parsed.data.UMAMI_URL).toBe("https://umami.example");
  });

  it("reports invalid JSON instead of throwing", () => {
    expect(() =>
      parseEnv({ ...required, KISSKH_URLS: "not-json" }),
    ).not.toThrow();
    const parsed = parseEnv({ ...required, KISSKH_URLS: "not-json" });
    expect(parsed.success).toBe(false);
  });

  it("requires TMDB_API_KEY", () => {
    const parsed = parseEnv({ TMDB_API_KEY: "" });
    expect(parsed.success).toBe(false);
  });
});
