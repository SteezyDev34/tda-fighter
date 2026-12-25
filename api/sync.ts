import type { VercelRequest, VercelResponse } from "@vercel/node";
import { redis, redisEnv } from "./_lib/redis.js";

/** One stored value: `t` is when it was edited on the device, `s` when the server received it. */
interface Entry {
  v: unknown;
  t: number;
  s: number;
}

const HASH = "tdaf:data";

async function readAll() {
  const flat = await redis<string[]>(["HGETALL", HASH]);
  const all: Record<string, Entry> = {};
  for (let i = 0; i < flat.length; i += 2) all[flat[i]] = JSON.parse(flat[i + 1]) as Entry;
  return all;
}

/**
 * Keeps the app's data on the server so every device sees the same thing.
 * The app sends the values it changed and gets back those changed since its last visit.
 * For each value, the latest edit wins.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === "GET") return keepAlive(req, res);
  if (req.method !== "POST") return res.status(405).send("POST uniquement");
  const missing = [
    !redisEnv() && "la base Upstash Redis (KV_REST_API_URL et KV_REST_API_TOKEN)",
    !process.env.TDAF_ACCESS_CODE?.trim() && "TDAF_ACCESS_CODE",
  ].filter(Boolean);
  if (missing.length) {
    return res
      .status(503)
      .send(`Ce déploiement ne voit pas ${missing.join(" ni ")} (env : ${process.env.VERCEL_ENV ?? "?"}).`);
  }
  if (String(req.headers["x-tdaf-code"] ?? "").trim() !== process.env.TDAF_ACCESS_CODE!.trim()) {
    return res.status(401).send("Code d'accès incorrect.");
  }

  const { since = 0, changes = {} } = req.body as {
    since?: number;
    changes?: Record<string, { v: unknown; t: number }>;
  };

  try {
    // A little margin: a value written while this request reads comes back next time.
    const cursor = Date.now() - 5_000;
    const all = await readAll();
    const now = Date.now();
    const accepted = new Set<string>();
    const writes: string[] = [];
    for (const [key, change] of Object.entries(changes)) {
      const current = all[key];
      if (current && current.t > change.t) continue; // a newer edit from another device wins
      all[key] = { v: change.v, t: change.t, s: now };
      accepted.add(key);
      writes.push(key, JSON.stringify(all[key]));
    }
    if (writes.length) await redis(["HSET", HASH, ...writes]);

    // Sent back: everything newer than the device's last visit, and the edits it lost.
    const out: Record<string, { v: unknown; t: number }> = {};
    for (const [key, e] of Object.entries(all)) {
      if (!accepted.has(key) && (e.s > since || key in changes)) out[key] = { v: e.v, t: e.t };
    }
    return res.json({ cursor, values: out });
  } catch (err) {
    console.error(err);
    // The reason is shown in the app, so it can be fixed without opening the Vercel logs.
    return res.status(502).send(`Le stockage en ligne ne répond pas (${(err as Error).message}).`);
  }
}

/**
 * GET, called once a day by Vercel (vercel.json, "crons"): one small write keeps the free
 * Upstash database active, since Upstash archives it after 14 days without any request.
 * Kept in this file because the Hobby plan allows at most 12 functions.
 */
async function keepAlive(req: VercelRequest, res: VercelResponse) {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && req.headers.authorization !== `Bearer ${secret}`) return res.status(401).send("Non autorisé.");
  if (!redisEnv()) return res.status(503).send("Ce déploiement ne voit pas la base Upstash Redis.");
  try {
    await redis(["SET", "tdaf:keepalive", new Date().toISOString()]);
    return res.send("Base Upstash gardée active.");
  } catch (err) {
    console.error(err);
    return res.status(502).send(`Le stockage en ligne ne répond pas (${(err as Error).message}).`);
  }
}
