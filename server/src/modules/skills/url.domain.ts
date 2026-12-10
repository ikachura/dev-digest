/**
 * Pure URL / address rules for server-side fetches of URLs chosen by someone else
 * (the skills URL import, links in a PR description). The address helpers are
 * re-exported for platform code by platform/url-guard.ts (used by safe-fetch.ts);
 * they live here because a domain file may not import from platform/.
 */
import { isIP } from 'node:net';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** This machine (localhost names). Callers decide what that permits (skills: plain http allowed). */
export function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase()) || hostname.toLowerCase().endsWith('.localhost');
}

function ipv4Parts(ip: string): number[] {
  return ip.split('.').map(Number);
}

function isPublicOrLoopbackIpv4(ip: string): boolean {
  const [a = 0, b = 0, c = 0] = ipv4Parts(ip);
  if (a === 127) return true;
  if (a === 0 || a === 10 || a >= 224) return false;
  if (a === 169 && b === 254) return false; // link-local, cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && c === 0) return false; // IETF protocol assignments
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
  return true;
}

/**
 * The 8 16-bit groups of an IPv6 address, whatever its spelling: `::` runs,
 * hex or dotted IPv4 tail (`::ffff:10.0.0.1` and `::ffff:a00:1` give the same
 * groups — the URL parser always rewrites the first into the second).
 */
function ipv6Groups(ip: string): number[] | null {
  let text = ip.toLowerCase().replace(/%.*$/, '');
  const dotted = text.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted?.[1] && dotted[2]) {
    const [a = 0, b = 0, c = 0, d = 0] = ipv4Parts(dotted[2]);
    text = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 1 ? fill !== 0 : fill < 0) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? fill : 0).fill('0'), ...tail].map((g) =>
    /^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN,
  );
  return groups.length === 8 && groups.every((g) => !Number.isNaN(g)) ? groups : null;
}

function isPublicOrLoopbackIpv6(ip: string): boolean {
  const g = ipv6Groups(ip);
  if (!g) return false;
  const [g0 = 0, g1 = 0, , , , g5 = 0, g6 = 0, g7 = 0] = g;
  const zeroUntil = (n: number) => g.slice(0, n).every((x) => x === 0);
  if (zeroUntil(7) && g7 === 1) return true; // ::1
  // IPv4-mapped (::ffff:0:0/96) → judge the IPv4 part.
  if (zeroUntil(5) && g5 === 0xffff) {
    return isPublicOrLoopbackIpv4(`${g6 >> 8}.${g6 & 255}.${g7 >> 8}.${g7 & 255}`);
  }
  if (zeroUntil(6)) return false; // ::, IPv4-compatible ::/96
  if (g0 === 0x64 && g1 === 0xff9b) return false; // NAT64 64:ff9b::/96
  if (g0 === 0x2002) return false; // 6to4 — embeds an arbitrary IPv4
  if ((g0 & 0xfe00) === 0xfc00) return false; // unique local fc00::/7
  if ((g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0) return false; // link / site local
  if ((g0 & 0xff00) === 0xff00) return false; // multicast
  return true;
}

/**
 * True for a public address or loopback; false for private, link-local (cloud
 * metadata at 169.254.169.254), CGNAT, unspecified, multicast and reserved
 * ranges, in every IPv6 spelling (mapped, NAT64, 6to4).
 */
export function isPublicOrLoopbackIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return isPublicOrLoopbackIpv4(ip);
  if (v === 6) return isPublicOrLoopbackIpv6(ip);
  return false;
}

/** True for a loopback address (127/8, ::1, ::ffff:127.x). */
export function isLoopbackIp(ip: string): boolean {
  if (isIP(ip) === 4) return ip.startsWith('127.');
  const g = ipv6Groups(ip);
  if (!g) return false;
  const zeroUntil = (n: number) => g.slice(0, n).every((x) => x === 0);
  return (zeroUntil(7) && g[7] === 1) || (zeroUntil(5) && g[5] === 0xffff && (g[6] ?? 0) >> 8 === 127);
}

/** decodeURIComponent that keeps a malformed escape (`%E0%A4%A`) as it is. */
function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** Name hint from the URL: the file name, or the folder holding a SKILL.md. */
export function nameHintFromUrl(url: URL): string {
  const parts = url.pathname.split('/').filter(Boolean).map(safeDecode);
  const file = parts.at(-1) ?? '';
  const base = file.replace(/\.(md|markdown)$/i, '');
  if (base.toLowerCase() === 'skill' && parts.length > 1) return parts.at(-2) ?? base;
  return base || url.hostname;
}
