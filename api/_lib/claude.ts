import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { JournalEntry, NutritionProfile } from "../../src/nutrition/types";
import { loadKnowledge } from "./knowledge.js";
import { slotLabel } from "./shared.js";

export const client = new Anthropic();
export const MODEL = "claude-opus-5-5";

const ROLE = `Tu es le coach nutrition de TDA Fighter, une app pour les personnes TDAH.
Réponds en français, avec des phrases courtes et des actions concrètes. Pas de culpabilisation.
Appuie-toi d'abord sur les ressources nutritionnelles fournies (balises <document>), puis sur les critères et le journal de la personne.
Si les ressources ne couvrent pas la question, dis-le et donne un conseil prudent et général.
Tu ne poses pas de diagnostic médical ; en cas de doute de santé, oriente vers un professionnel.`;

const CRITERIA_LABELS: Record<string, string> = {
  body: "moi (sexe, âge, poids, taille, activité, protocole)",
  goal: "objectif",
  likes: "j'aime",
  dislikes: "je n'aime pas",
  allergies: "allergies ou intolérances",
  budget: "budget",
  cookingTime: "temps pour cuisiner",
};

function describeContext(profile: NutritionProfile, journal: JournalEntry[]) {
  const { targets, ...text } = profile;
  const criteria = [
    ...Object.entries(text)
      .filter(([, v]) => typeof v === "string" && v.trim())
      .map(([k, v]) => `- ${CRITERIA_LABELS[k] ?? k} : ${v}`),
    ...(targets
      ? [`- objectifs journaliers : ${targets.kcal} kcal, ${targets.protein} g protéines, ${targets.carbs} g glucides, ${targets.fat} g lipides`]
      : []),
  ].join("\n");
  const eaten = journal
    .map((e) => {
      const n = e.nutrients;
      const macros = n ? ` (${n.kcal} kcal, P ${n.protein} g, G ${n.carbs} g, L ${n.fat} g)` : "";
      return `- ${e.date} · ${slotLabel(e.slot)} : ${e.description}${macros}`;
    })
    .join("\n");
  return `<criteres>\n${criteria || "Aucun critère renseigné."}\n</criteres>
<journal date_du_jour="${new Date().toISOString().slice(0, 10)}">\n${eaten || "Journal vide."}\n</journal>`;
}

/**
 * System prompt: the stable part (role + Drive knowledge) is cached,
 * the personal context (criteria + journal) changes on every request.
 */
export async function buildSystem(
  profile: NutritionProfile,
  journal: JournalEntry[],
): Promise<Anthropic.TextBlockParam[]> {
  const knowledge = await loadKnowledge();
  return [
    {
      type: "text",
      text: `${ROLE}\n\n<ressources>\n${knowledge || "Aucune ressource chargée."}\n</ressources>`,
      cache_control: { type: "ephemeral" },
    },
    { type: "text", text: describeContext(profile, journal) },
  ];
}

// --- Where the AI answers: Claude Code on the Mac mini first, the Claude API if it doesn't answer ---

/** Who answered, sent back in the X-AI-Source header. */
export type AiSource = "claude-code" | "api";
type Effort = "low" | "medium" | "high";
type System = string | Anthropic.TextBlockParam[];

const RELAY_URL = process.env.CLAUDE_CODE_RELAY_URL?.trim().replace(/\/+$/, "");
// Trimmed: a pasted value often ends with a space or a line break.
const RELAY_SECRET = process.env.CLAUDE_CODE_RELAY_SECRET?.trim();
/** The Mac must answer this fast, or the API takes over. */
const HEALTH_TIMEOUT_MS = 4000;
const RELAY_TIMEOUT_MS = 150_000;

const systemText = (system: System) => (typeof system === "string" ? system : system.map((b) => b.text).join("\n\n"));

const relayFetch = (path: string, init: RequestInit, timeout: number) =>
  fetch(`${RELAY_URL}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${RELAY_SECRET}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(timeout),
  });

/** Why the Mac didn't answer, for GET /api/chat (never the secret itself). */
export let relayProblem = "";

/** "absent" when no Mac is set up, else whether it answers right now. */
export async function relayStatus(): Promise<"absent" | "joignable" | "injoignable"> {
  if (!RELAY_URL || !RELAY_SECRET) return "absent";
  try {
    const res = await relayFetch("/health", { method: "GET" }, HEALTH_TIMEOUT_MS);
    relayProblem = res.ok
      ? ""
      : res.status === 401
        ? "secret refusé par le Mac (CLAUDE_CODE_RELAY_SECRET différent de celui du Mac)"
        : `le Mac a répondu ${res.status}`;
    return res.ok ? "joignable" : "injoignable";
  } catch (err) {
    const e = err as Error & { cause?: { code?: string } };
    relayProblem =
      e.name === "TimeoutError" ? `pas de réponse en ${HEALTH_TIMEOUT_MS / 1000} s` : `${e.message}${e.cause?.code ? ` (${e.cause.code})` : ""}`;
    return "injoignable";
  }
}

/**
 * Structured answer validated by the schema. Claude Code on the Mac mini is tried first;
 * if it is off, slow or wrong, the Claude API answers. Null when the model refuses.
 */
export async function generate<T extends z.ZodType>(opts: {
  system: System;
  prompt: string;
  schema: T;
  effort: Effort;
  maxTokens: number;
}): Promise<{ output: z.infer<T> | null; source: AiSource }> {
  if ((await relayStatus()) === "joignable") {
    try {
      const res = await relayFetch(
        "/generate",
        {
          method: "POST",
          body: JSON.stringify({
            system: systemText(opts.system),
            prompt: opts.prompt,
            schema: z.toJSONSchema(opts.schema),
            effort: opts.effort,
            model: MODEL,
          }),
        },
        RELAY_TIMEOUT_MS,
      );
      if (!res.ok) throw new Error(`relais ${res.status} : ${await res.text()}`);
      const parsed = opts.schema.safeParse(((await res.json()) as { output: unknown }).output);
      if (!parsed.success) throw new Error(`réponse hors format : ${parsed.error.message}`);
      return { output: parsed.data, source: "claude-code" };
    } catch (err) {
      console.error("Claude Code indisponible, passage à l'API :", err);
      relayProblem = `Claude Code a échoué : ${(err as Error).message}`.slice(0, 400);
    }
  }
  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: opts.maxTokens,
    output_config: { effort: opts.effort, format: zodOutputFormat(opts.schema) },
    system: opts.system,
    messages: [{ role: "user", content: opts.prompt }],
  });
  const output = response.stop_reason === "refusal" ? null : (response.parsed_output as z.infer<T> | null);
  return { output, source: "api" };
}

/** A conversation as one prompt, since `claude -p` takes a single message. */
function conversationPrompt(messages: Anthropic.MessageParam[]) {
  const text = (m: Anthropic.MessageParam) =>
    typeof m.content === "string" ? m.content : m.content.map((b) => ("text" in b ? b.text : "")).join("");
  if (messages.length === 1) return text(messages[0]);
  const lines = messages.map((m) => `<${m.role === "user" ? "personne" : "coach"}>\n${text(m)}\n</${m.role === "user" ? "personne" : "coach"}>`);
  return `Voici notre conversation jusqu'ici :\n\n${lines.join("\n\n")}\n\nRéponds au dernier message de la personne, directement, sans balises.`;
}

/**
 * Streams a text answer through `write`. Claude Code first; the API takes over only
 * if nothing was written yet. Returns who answered and whether the model refused.
 */
export async function streamText(opts: {
  system: System;
  messages: Anthropic.MessageParam[];
  effort: Effort;
  maxTokens: number;
  onStart: (source: AiSource) => void;
  write: (text: string) => void;
}): Promise<{ source: AiSource; refused: boolean }> {
  if ((await relayStatus()) === "joignable") {
    let started = false;
    try {
      const res = await relayFetch(
        "/generate",
        {
          method: "POST",
          body: JSON.stringify({
            system: systemText(opts.system),
            prompt: conversationPrompt(opts.messages),
            effort: opts.effort,
            model: MODEL,
            stream: true,
          }),
        },
        RELAY_TIMEOUT_MS,
      );
      if (!res.ok || !res.body) throw new Error(`relais ${res.status} : ${await res.text()}`);
      const decoder = new TextDecoder();
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        const t = decoder.decode(chunk, { stream: true });
        if (!t) continue;
        if (!started) opts.onStart("claude-code");
        started = true;
        opts.write(t);
      }
      if (started) return { source: "claude-code", refused: false };
      throw new Error("réponse vide");
    } catch (err) {
      console.error("Claude Code indisponible pour le coach :", err);
      relayProblem = `Claude Code a échoué : ${(err as Error).message}`.slice(0, 400);
      if (started) return { source: "claude-code", refused: false };
    }
  }
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: opts.maxTokens,
    output_config: { effort: opts.effort },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: opts.system,
    messages: opts.messages,
  });
  opts.onStart("api");
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") opts.write(event.delta.text);
  }
  const final = await stream.finalMessage();
  return { source: "api", refused: final.stop_reason === "refusal" };
}

/**
 * Message shown when no AI answered: says why (Mac off, API without credit)
 * instead of a bare "unavailable".
 */
export function aiDownMessage(err: unknown, what: string) {
  const text = String((err as Error)?.message ?? err);
  const mac = RELAY_URL ? `le Mac mini n'a pas abouti (${relayProblem || "raison inconnue"})` : "Claude Code n'est pas configuré";
  const api = /credit|billing|balance/i.test(text)
    ? "l'API Claude n'a plus de crédit"
    : /401|authentication|api.key/i.test(text)
      ? "la clé de l'API Claude est refusée"
      : "l'API Claude a échoué";
  return `${what} : ${mac}, et ${api}.`;
}
