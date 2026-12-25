// Relais Claude Code pour TDA Fighter, à lancer sur le Mac mini.
// L'app (sur Vercel) lui envoie ses demandes d'IA ; il les fait traiter par `claude -p`
// avec l'abonnement Claude du Mac. Aucune dépendance : Node 18 ou plus suffit.
//
// Variables d'environnement (voir README.md) :
//   RELAY_SECRET             obligatoire, le même que CLAUDE_CODE_RELAY_SECRET dans Vercel
//   CLAUDE_CODE_OAUTH_TOKEN  le jeton de `claude setup-token` (sinon la connexion de `claude` est utilisée)
//   RELAY_PORT               port local, 8787 par défaut
//   CLAUDE_BIN               chemin de `claude`, "claude" par défaut

import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { timingSafeEqual } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SECRET = process.env.RELAY_SECRET ?? "";
const PORT = Number(process.env.RELAY_PORT) || 8787;
const CLAUDE = process.env.CLAUDE_BIN || "claude";
const MAX_BODY = 4 * 1024 * 1024;
const MAX_JOBS = 3;
const JOB_TIMEOUT_MS = 4 * 60_000;
const EFFORTS = new Set(["low", "medium", "high", "xhigh", "max"]);

if (SECRET.length < 32) {
  console.error("RELAY_SECRET manquant ou trop court (32 caractères minimum).");
  process.exit(1);
}

let running = 0;

// At most 30 requests and 20 wrong secrets a minute, whoever sends them.
const MAX_PER_MINUTE = 30;
const MAX_BAD_PER_MINUTE = 20;
let windowStart = Date.now();
let count = 0;
let bad = 0;
const tick = () => {
  if (Date.now() - windowStart > 60_000) {
    windowStart = Date.now();
    count = 0;
    bad = 0;
  }
};

const authorized = (req) => {
  const given = Buffer.from(req.headers.authorization ?? "");
  const expected = Buffer.from(`Bearer ${SECRET}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error("trop gros"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });

/**
 * Runs `claude -p` with no tools, in an empty folder, so it only answers the prompt.
 * The prompt goes through stdin and the system prompt through a file (they can be long).
 */
async function runClaude({ system, prompt, schema, effort, model, stream }, onText) {
  const dir = await mkdtemp(join(tmpdir(), "tdaf-relay-"));
  try {
    const systemFile = join(dir, "system.txt");
    await writeFile(systemFile, system ?? "");
    const args = [
      "-p",
      "--output-format", stream ? "stream-json" : "json",
      "--system-prompt-file", systemFile,
      "--tools", "",
      // Also removes every MCP tool (built-in servers included). "*" would also block the
      // internal tool Claude Code uses to return structured JSON.
      "--disallowedTools", "mcp__*",
      "--strict-mcp-config",
      "--disable-slash-commands",
      "--no-session-persistence",
      "--permission-mode", "dontAsk",
      "--max-turns", "3",
    ];
    if (model) args.push("--model", model);
    if (EFFORTS.has(effort)) args.push("--effort", effort);
    if (schema) {
      // Claude Code's validator doesn't know the draft 2020-12 meta-schema that zod announces.
      const { $schema, ...rest } = schema;
      args.push("--json-schema", JSON.stringify(rest));
    }
    if (stream) args.push("--verbose", "--include-partial-messages");

    // The subscription must be used: an API key in the environment would take precedence.
    const env = { ...process.env };
    delete env.ANTHROPIC_API_KEY;
    delete env.ANTHROPIC_AUTH_TOKEN;
    delete env.RELAY_SECRET;

    return await new Promise((resolve, reject) => {
      const child = spawn(CLAUDE, args, { cwd: dir, env, stdio: ["pipe", "pipe", "pipe"] });
      const timer = setTimeout(() => child.kill("SIGTERM"), JOB_TIMEOUT_MS);
      let out = "";
      let err = "";
      let pending = "";
      let result = null;
      child.stdout.on("data", (c) => {
        if (!stream) return void (out += c);
        pending += c;
        const lines = pending.split("\n");
        pending = lines.pop();
        for (const line of lines) {
          if (!line.trim()) continue;
          let msg;
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }
          const ev = msg.type === "stream_event" ? msg.event : null;
          if (ev?.type === "content_block_delta" && ev.delta?.type === "text_delta") onText(ev.delta.text);
          if (msg.type === "result") result = msg;
        }
      });
      child.stderr.on("data", (c) => (err += c));
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (!stream) {
          try {
            result = JSON.parse(out);
          } catch {
            return reject(new Error(`claude a quitté (${code}) : ${err.slice(0, 500) || out.slice(0, 500)}`));
          }
        }
        if (!result || result.is_error) {
          return reject(new Error(`claude a échoué (${code}) : ${result?.result ?? err.slice(0, 500)}`));
        }
        resolve(result);
      });
      child.stdin.end(prompt ?? "");
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The structured answer: `structured_output` when a schema was given, else the text parsed as JSON. */
function structured(result) {
  if (result.structured_output !== undefined) return result.structured_output;
  const text = String(result.result ?? "").replace(/^```(?:json)?\s*|\s*```$/g, "");
  return JSON.parse(text);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://relay");
  tick();
  // Wrong secrets (often bots scanning the public address) never block the app's own requests.
  if (!authorized(req)) {
    bad++;
    if (bad <= MAX_BAD_PER_MINUTE) console.error(`${new Date().toISOString()} refusé : mauvais secret`);
    res.writeHead(bad > MAX_BAD_PER_MINUTE ? 429 : 401).end();
    return;
  }
  if (count >= MAX_PER_MINUTE) {
    res.writeHead(429).end();
    return;
  }
  count++;
  if (req.method === "GET" && url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ ok: true, running }));
    return;
  }
  if (req.method !== "POST" || url.pathname !== "/generate") {
    res.writeHead(404).end();
    return;
  }
  if (running >= MAX_JOBS) {
    res.writeHead(503).end("occupé");
    return;
  }

  running++;
  const started = Date.now();
  let job;
  try {
    job = JSON.parse(await readBody(req));
    if (job.stream) {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      await runClaude(job, (t) => res.write(t));
      res.end();
    } else {
      const result = await runClaude(job);
      const body = job.schema ? { output: structured(result) } : { text: result.result };
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    }
    console.log(`${new Date().toISOString()} ok ${job.stream ? "flux" : "json"} en ${Math.round((Date.now() - started) / 1000)} s`);
  } catch (e) {
    console.error(`${new Date().toISOString()} échec : ${e.message}`);
    if (!res.headersSent) res.writeHead(502).end(String(e.message).slice(0, 300));
    else res.end();
  } finally {
    running--;
  }
});

// Only on this Mac: the tunnel (cloudflared or Tailscale) is what reaches it from outside.
server.listen(PORT, "127.0.0.1", () => console.log(`Relais Claude Code prêt sur http://127.0.0.1:${PORT}`));
