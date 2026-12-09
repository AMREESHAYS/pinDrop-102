import { getStore } from "@netlify/blobs";
import { expiryOf, shred } from "./vault.mjs";

/* ------------------------------------------------------------------ */
/*  Daily sweep (schedule in netlify.toml). Blobs have no TTL, and the */
/*  vault only enforces a fuse when someone reads that PIN, so without */
/*  this an expired note stays stored and its PIN stays taken forever. */
/* ------------------------------------------------------------------ */

const WINDOWS = { miss: 10 * 60_000, miss48: 10 * 60_000, missall: 10 * 60_000, create: 3600_000 };

export async function sweep(now = Date.now()) {
  const drops = getStore({ name: "pindrop", consistency: "strong" });
  let shredded = 0;
  for (const { key } of (await drops.list()).blobs) {
    const rec = await drops.get(key, { type: "json" }).catch(() => null);
    // shortcut: no conditional delete in Blobs, so a drop sealed onto this PIN in the
    // milliseconds between get and delete would be lost; move to a CAS tombstone if that ever shows up.
    if (rec && expiryOf(rec) <= now) {
      await shred(key);
      shredded++;
    }
  }

  // Guess/create counters from past windows are dead weight.
  const limits = getStore({ name: "pindrop-limits", consistency: "strong" });
  let counters = 0;
  for (const { key } of (await limits.list()).blobs) {
    const win = WINDOWS[key.split("/")[0]] ?? WINDOWS.create;
    const rec = await limits.get(key, { type: "json" }).catch(() => null);
    if (!rec || (Number(rec.w) + 1) * win <= now) {
      await limits.delete(key);
      counters++;
    }
  }
  return { shredded, counters };
}

export default async () => Response.json(await sweep());
