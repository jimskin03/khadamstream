export interface AddonConfig {
  tbKey: string;
}

export const EMPTY_CONFIG: AddonConfig = { tbKey: "" };

export function encodeConfig(config: AddonConfig): string {
  const key = config.tbKey.trim();
  if (!key) return "";
  return Buffer.from(JSON.stringify({ tbKey: key }), "utf8").toString(
    "base64url",
  );
}

export function decodeConfig(raw: string | undefined): AddonConfig {
  if (!raw) return { ...EMPTY_CONFIG };
  try {
    const parsed = JSON.parse(
      Buffer.from(raw, "base64url").toString("utf8"),
    ) as { tbKey?: unknown };
    const tbKey = typeof parsed.tbKey === "string" ? parsed.tbKey.trim() : "";
    return { tbKey };
  } catch {
    return { ...EMPTY_CONFIG };
  }
}

export function configPrefix(config: AddonConfig): string {
  const encoded = encodeConfig(config);
  return encoded ? `/${encoded}` : "";
}
