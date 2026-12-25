import type { VercelRequest, VercelResponse } from "@vercel/node";
import { z } from "zod";
import type { MealSlot } from "../src/nutrition/types";
import { aiDownMessage, buildSystem, generate } from "./_lib/claude.js";
import { avoidText, MealSchema, METHOD, scheduleText, ShoppingSchema, type Schedule } from "./_lib/plan.js";
import { slotLabel } from "./_lib/shared.js";

const PlanSchema = z.object({ meals: z.array(MealSchema), shopping: ShoppingSchema });

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return res.status(405).send("POST uniquement");
  const { slots, dayType, schedule, profile, journal, avoid } = req.body as {
    avoid?: string[];
    slots: MealSlot[];
    dayType?: "training" | "rest";
    schedule?: Schedule;
    profile: Parameters<typeof buildSystem>[0];
    journal: Parameters<typeof buildSystem>[1];
  };

  try {
    const { output, source } = await generate({
      maxTokens: 16000,
      effort: "medium",
      schema: PlanSchema,
      system: await buildSystem(profile, journal),
      prompt: `Propose un repas pour : ${slots.map(slotLabel).join(", ")}.
Aujourd'hui est un ${dayType === "rest" ? "jour de repos (sans entraînement)" : "jour d'entraînement"} : utilise les apports prévus pour ce type de jour dans le protocole (jour training ou jour repos ; jour « on » ou « off » pour les diets cycliques).
${scheduleText(schedule, dayType !== "rest")}
${METHOD}
${avoidText(avoid)}
Recettes simples, 5 étapes max. Dans "why", explique en une phrase pourquoi ce repas me convient.
Puis fais la liste de courses de tous ces repas : quantités additionnées, regroupées par rayon.`,
    });
    res.setHeader("X-AI-Source", source);

    if (!output) {
      return res.status(502).send("Aucun plan généré.");
    }
    const plan = output;
    res.json({ meals: plan.meals, shopping: plan.shopping.map((s) => ({ ...s, checked: false })) });
  } catch (err) {
    console.error(err);
    res.status(503).send(aiDownMessage(err, "Le générateur est indisponible"));
  }
}
