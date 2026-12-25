import type { VercelRequest, VercelResponse } from "@vercel/node";
import { z } from "zod";
import { aiDownMessage, buildSystem, generate } from "./claude.js";

const ReviewSchema = z.object({
  summary: z.string(),
  trends: z.array(z.string()),
  advice: z.array(z.string()),
  focus: z.string(),
});

/**
 * Weekly food review, served by api/daily-report.ts (kind "week") to stay under the 12 functions
 * of the Hobby plan. The app computes the figures (regularity, skipped meals, water, energy, sport);
 * the AI reads them with the journal and gives advice based on the trends.
 */
export async function weekReview(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return res.status(405).send("POST uniquement");
  const { figures, profile, journal } = req.body as {
    /** Text from describeWeek: the week's figures, day by day. */
    figures: string;
    profile: Parameters<typeof buildSystem>[0];
    /** Lines of the week. */
    journal: Parameters<typeof buildSystem>[1];
  };
  if (typeof figures !== "string" || !figures.trim()) return res.status(400).send("Chiffres de la semaine manquants.");

  try {
    const { output, source } = await generate({
      maxTokens: 8000,
      effort: "medium",
      schema: ReviewSchema,
      system: await buildSystem(profile, journal),
      prompt: `Fais le bilan de ma semaine d'alimentation à partir de ces chiffres, calculés par l'app (ne les recalcule pas) :

${figures}

Regarde la régularité des repas, les repas sautés, l'hydratation, et le lien avec mon énergie et le sport.
Ne tire de conclusion que de ce qui est noté : un jour sans rien de noté n'est pas un jour sans manger, et un lien entre
énergie et repas ou sport n'est qu'une piste sur une semaine, pas une preuve. Si les données sont trop maigres, dis-le simplement.
Ton bienveillant, aucune culpabilisation, phrases courtes (je suis TDAH).

- "summary" : 2 phrases maximum sur la semaine.
- "trends" : 2 à 4 tendances concrètes, chiffrées quand c'est possible.
- "advice" : 1 à 3 conseils simples et faisables, tirés de ces tendances et de mes ressources.
- "focus" : une seule chose à viser la semaine prochaine.`,
    });
    res.setHeader("X-AI-Source", source);

    if (!output) {
      return res.status(502).send("Aucun bilan généré.");
    }
    res.json(output);
  } catch (err) {
    console.error(err);
    res.status(503).send(aiDownMessage(err, "Le bilan de la semaine est indisponible"));
  }
}
