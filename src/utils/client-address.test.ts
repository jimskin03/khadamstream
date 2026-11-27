import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { extractHeaderInfo } from "../api/router/analytics.js";
import { resolveClientAddress } from "./client-address.js";

describe("resolveClientAddress", () => {
  it("prefers the Cloudflare client address", () => {
    expect(
      resolveClientAddress({
        cfConnectingIp: "203.0.113.9",
        forwardedFor: "198.51.100.4, 10.0.0.1",
        remoteAddress: "172.18.0.1",
      }),
    ).toBe("203.0.113.9");
  });

  it("uses the first forwarded hop when Cloudflare is absent", () => {
    expect(
      resolveClientAddress({
        forwardedFor: " 198.51.100.4, 10.0.0.1 ",
        remoteAddress: "::ffff:172.18.0.1",
      }),
    ).toBe("198.51.100.4");
  });

  it("uses the socket address and strips the IPv4-mapped prefix", () => {
    expect(
      resolveClientAddress({
        remoteAddress: "::ffff:192.168.100.22",
      }),
    ).toBe("192.168.100.22");
  });

  it("returns unknown when no address is available", () => {
    expect(
      resolveClientAddress({
        cfConnectingIp: " ",
        forwardedFor: "",
      }),
    ).toBe("unknown");
  });
});

describe("extractHeaderInfo", () => {
  const app = new Hono();
  app.get("/who", (c) => c.json(extractHeaderInfo(c)));

  it("reads the socket when proxy headers are absent", async () => {
    const response = await app.request(
      "/who",
      {},
      {
        incoming: {
          socket: {
            remoteAddress: "::ffff:192.168.100.22",
            remotePort: 4321,
            remoteFamily: "IPv6",
          },
        },
      },
    );
    expect(await response.json()).toMatchObject({ ip: "192.168.100.22" });
  });

  it("returns unknown when the socket is unavailable", async () => {
    const response = await app.request("/who");
    expect(await response.json()).toMatchObject({ ip: "unknown" });
  });
});
