import { createHash } from "node:crypto";
import { cacheGet, cacheSet, TTL } from "./cache.js";

const TORBOX_ORIGIN = "https://api.torbox.app/v1/api";

interface TorboxResponse<T> {
  success?: boolean;
  error?: string;
  detail?: string;
  data?: T;
}

interface CreatedWebDownload {
  webdownload_id?: number;
  hash?: string;
}

export async function checkTorboxKey(tbKey: string): Promise<{
  ok: boolean;
  message: string;
}> {
  const key = tbKey.trim();
  if (!key) return { ok: false, message: "Paste a TorBox API key first." };
  try {
    const response = await fetch(`${TORBOX_ORIGIN}/user/me`, {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    const body = (await response.json()) as TorboxResponse<{
      email?: string;
      plan?: string | number;
    }>;
    if (!response.ok || body.success === false) {
      return {
        ok: false,
        message: body.detail || body.error || `TorBox rejected the key (${response.status}).`,
      };
    }
    const plan = body.data?.plan ? ` Plan ${body.data.plan}.` : "";
    return { ok: true, message: `TorBox key accepted.${plan}` };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "TorBox request failed.",
    };
  }
}

export async function torboxStreamUrl(
  link: string,
  tbKey: string,
  clientIp: string,
): Promise<string | null> {
  const key = tbKey.trim();
  if (!key) return null;
  const cacheKey = `tb:${digest(key)}:${link}`;
  const cached = cacheGet<string>(cacheKey);
  const webId = cached ?? (await createWebDownload(link, key));
  if (!webId) return null;
  cacheSet(cacheKey, webId, TTL.torbox);
  const params = new URLSearchParams({
    token: key,
    web_id: webId,
    redirect: "true",
  });
  if (clientIp) params.set("user_ip", clientIp);
  return `${TORBOX_ORIGIN}/webdl/requestdl?${params.toString()}`;
}

async function createWebDownload(
  link: string,
  tbKey: string,
): Promise<string | null> {
  const data = new URLSearchParams({
    link,
    password: "",
    as_queued: "false",
    add_only_if_cached: "false",
  });
  try {
    const response = await fetch(`${TORBOX_ORIGIN}/webdl/createwebdownload`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tbKey}`,
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: data.toString(),
      signal: AbortSignal.timeout(15000),
    });
    const body = (await response.json()) as TorboxResponse<CreatedWebDownload>;
    if (!response.ok || body.success === false) return null;
    const id = body.data?.webdownload_id;
    return typeof id === "number" ? String(id) : null;
  } catch (error) {
    console.warn(
      `torbox create failed: ${error instanceof Error ? error.message : error}`,
    );
    return null;
  }
}

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}
