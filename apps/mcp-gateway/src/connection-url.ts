import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export type ConnectionUrlCheck = { ok: true; url: string } | { ok: false; reason: string };

/** Local tests may point connections at 127.0.0.1 mock servers. Never set this in production. */
export function privateMcpUrlsAllowed(): boolean {
  return process.env.ALLOW_PRIVATE_MCP_URLS === "true";
}

function ipv4Parts(address: string): number[] | null {
  const parts = address.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return parts;
}

export function isBlockedIpv4(address: string): boolean {
  const parts = ipv4Parts(address);
  if (!parts) return true;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8 unspecified / "this network"
  if (a === 10) return true; // RFC1918
  if (a === 127) return true; // loopback
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a === 169 && b === 254) return true; // link-local and cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 192 && b === 0 && parts[2] === 0) return true; // IETF protocol assignments
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a >= 224) return true; // multicast, reserved, broadcast
  return false;
}

function expandIpv6(address: string): number[] | null {
  let text = address.toLowerCase();
  const zone = text.indexOf("%");
  if (zone !== -1) text = text.slice(0, zone);
  // Embedded dotted IPv4 tail, e.g. ::ffff:127.0.0.1
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (dotted) {
    const v4 = ipv4Parts(dotted[1]!);
    if (!v4) return null;
    const hi = ((v4[0]! << 8) | v4[1]!).toString(16);
    const lo = ((v4[2]! << 8) | v4[3]!).toString(16);
    text = text.slice(0, dotted.index) + hi + ":" + lo;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string): number[] | null => {
    if (part === "") return [];
    const out: number[] = [];
    for (const piece of part.split(":")) {
      if (!/^[0-9a-f]{1,4}$/.test(piece)) return null;
      out.push(parseInt(piece, 16));
    }
    return out;
  };
  const head = parse(halves[0] ?? "");
  const tail = halves.length === 2 ? parse(halves[1] ?? "") : [];
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - tail.length;
  if (missing < 1) return null;
  return [...head, ...Array<number>(missing).fill(0), ...tail];
}

export function isBlockedIpv6(address: string): boolean {
  const groups = expandIpv6(address);
  if (!groups) return true;
  const g = groups as number[];
  const allZeroHead = g.slice(0, 5).every((part) => part === 0);
  if (g.every((part) => part === 0)) return true; // :: unspecified
  if (allZeroHead && g[5] === 0 && g[6] === 0 && g[7] === 1) return true; // ::1 loopback
  // IPv4-mapped (::ffff:a.b.c.d), IPv4-compatible (::a.b.c.d), and NAT64 (64:ff9b::/96)
  const mapped = allZeroHead && g[5] === 0xffff;
  const compatible = allZeroHead && g[5] === 0;
  const nat64 = g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((part) => part === 0);
  // 6to4 (2002:V4::/16) embeds an IPv4 address in groups 1 and 2.
  const sixToFour = g[0] === 0x2002;
  const embeddedIndex = sixToFour ? 1 : 6;
  if (mapped || compatible || nat64 || sixToFour) {
    const hi = g[embeddedIndex]!;
    const lo = g[embeddedIndex + 1]!;
    const v4 = [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff].join(".");
    if (isBlockedIpv4(v4)) return true;
    if (compatible && !sixToFour) return true; // deprecated IPv4-compatible form
  }
  const first = g[0]!;
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return isBlockedIpv4(address);
  if (family === 6) return isBlockedIpv6(address);
  return true;
}

/**
 * Accept only http(s) URLs whose host resolves exclusively to public addresses.
 * Checked on connection creation and again right before every outbound gateway fetch.
 */
export async function checkConnectionUrl(value: string): Promise<ConnectionUrlCheck> {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, reason: "A valid http or https MCP URL is required." };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: "A valid http or https MCP URL is required." };
  }
  if (url.username || url.password) {
    return { ok: false, reason: "Connection URLs must not contain credentials." };
  }
  if (privateMcpUrlsAllowed()) return { ok: true, url: url.toString() };

  let hostname = url.hostname.toLowerCase();
  if (hostname.startsWith("[") && hostname.endsWith("]")) hostname = hostname.slice(1, -1);
  if (!hostname) return { ok: false, reason: "A valid http or https MCP URL is required." };
  if (hostname === "localhost" || hostname.endsWith(".localhost")) {
    return { ok: false, reason: "Connection URLs must not point at internal or private addresses." };
  }
  let addresses: Array<{ address: string }>;
  try {
    addresses = isIP(hostname) ? [{ address: hostname }] : await lookup(hostname, { all: true });
  } catch {
    return { ok: false, reason: "The connection host could not be resolved." };
  }
  if (!addresses.length || addresses.some((entry) => isBlockedAddress(entry.address))) {
    return { ok: false, reason: "Connection URLs must not point at internal or private addresses." };
  }
  return { ok: true, url: url.toString() };
}
