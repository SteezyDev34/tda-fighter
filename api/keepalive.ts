import type { VercelRequest, VercelResponse } from "@vercel/node";
import { redis, redisEnv } from "./_lib/redis.js";

/**
 * Called once a day by Vercel (vercel.json, "crons"): one small write keeps the free
 * Upstash database active, since Upstash archives it after 14 days without any request.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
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
