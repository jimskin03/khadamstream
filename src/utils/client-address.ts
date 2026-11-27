// Cloudflare sets cf-connecting-ip. Otherwise use the first forwarded hop,
// then the socket peer. Docker's published-port proxy hides that peer.
export function resolveClientAddress(input: {
  cfConnectingIp?: string | undefined;
  forwardedFor?: string | undefined;
  remoteAddress?: string | undefined;
}): string {
  return (
    firstAddress(input.cfConnectingIp) ||
    firstAddress(input.forwardedFor) ||
    normalizeAddress(input.remoteAddress) ||
    "unknown"
  );
}

function firstAddress(header: string | undefined): string | undefined {
  if (!header) return undefined;
  return normalizeAddress(header.split(",")[0]);
}

function normalizeAddress(address: string | undefined): string | undefined {
  if (!address) return undefined;
  let value = address.trim();
  if (value.startsWith("[") && value.endsWith("]")) {
    value = value.slice(1, -1);
  }
  if (value.toLowerCase().startsWith("::ffff:")) {
    value = value.slice("::ffff:".length);
  }
  return value === "" ? undefined : value;
}
