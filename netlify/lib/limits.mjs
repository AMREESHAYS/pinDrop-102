import { getStore } from "@netlify/blobs";

/* ------------------------------------------------------------------ */
/*  Windowed counters for the vault (guesses, creates). Each update is */
/*  a compare-and-swap, so parallel requests can't all read the same   */
/*  old count.                                                         */
/* ------------------------------------------------------------------ */

const limits = () => getStore({ name: "pindrop-limits", consistency: "strong" });

export const clientIp = (req, context) =>
  context?.ip || req.headers.get("x-nf-client-connection-ip") || "unknown";

/** IPv6 hands every home line a /64, so one address is not one client: budget the /64
 *  (or a wider prefix: one free tunnel holds a whole /48). */
export function ipBucket(raw, bits = 64) {
  const ip = String(raw).split("%")[0].toLowerCase();
  if (!ip.includes(":")) return ip;
  const v4 = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) return v4[1];
  const [head, tail] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const groups = tail === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t];
  return `${groups.slice(0, bits / 16).map((g) => (parseInt(g, 16) || 0).toString(16)).join(":")}::/${bits}`;
}

const counterKey = (kind, ip, bits) => `${kind}/${ipBucket(ip, bits).replace(/[^A-Za-z0-9.]/g, "_")}`;

/** The current count of a windowed counter, without changing it. */
export async function peek(kind, ip, windowMs, bits = 64) {
  const got = await limits().get(counterKey(kind, ip, bits), { type: "json" }).catch(() => null);
  return got?.w === Math.floor(Date.now() / windowMs) ? Number(got.n) || 0 : 0;
}

/**
 * Add delta to a windowed counter as one compare-and-swap, so parallel
 * requests can't all read the same old count. Returns the new count, or
 * Infinity when it couldn't land (fail closed).
 */
export async function bump(kind, ip, delta, windowMs, bits = 64) {
  const store = limits();
  const key = counterKey(kind, ip, bits);
  for (let attempt = 0; attempt < 10; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, Math.random() * 15 * attempt)); // spread out racing writers
    const w = Math.floor(Date.now() / windowMs);
    const got = await store.getWithMetadata(key, { type: "json" });
    const cur = got?.data?.w === w ? Number(got.data.n) || 0 : 0;
    const n = Math.max(0, cur + delta);
    const res = await store.set(key, JSON.stringify({ w, n }), got ? { onlyIfMatch: got.etag } : { onlyIfNew: true });
    if (res.modified) return n;
  }
  return Infinity;
}
