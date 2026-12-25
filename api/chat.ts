import type { VercelRequest, VercelResponse } from "@vercel/node";
import { aiDownMessage, buildSystem, relayProblem, relayStatus, streamText } from "./_lib/claude.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // GET: is Claude Code on the Mac mini reachable? (no separate function: Vercel Hobby allows 12)
  if (req.method === "GET") {
    const claudeCode = await relayStatus();
    return res.json({
      claudeCode,
      ...(relayProblem && { raison: relayProblem }),
      ...(claudeCode !== "absent" && { adresse: process.env.CLAUDE_CODE_RELAY_URL?.trim() }),
    });
  }
  if (req.method !== "POST") return res.status(405).send("POST uniquement");
  const { messages, profile, journal } = req.body;

  try {
    const { refused } = await streamText({
      system: await buildSystem(profile, journal),
      messages,
      effort: "low",
      maxTokens: 4000,
      onStart: (source) => {
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("X-AI-Source", source);
      },
      write: (text) => res.write(text),
    });
    if (refused) res.write("\n\nJe ne peux pas répondre à cette question. Essaie de la reformuler.");
    res.end();
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.status(503).send(aiDownMessage(err, "Le coach est indisponible"));
    else res.end();
  }
}
