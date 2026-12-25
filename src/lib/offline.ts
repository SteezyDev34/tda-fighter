// Replis sans IA : quand ni Claude Code (Mac mini) ni l'API Claude ne répondent,
// l'app propose quand même quelque chose de simple, calculé ici avec des règles fixes.

import type { JournalEntry, Nutrients } from "../nutrition/types";
import { BUFFER, DEFAULT_MIN, FILL } from "../tasks/week";

/** Shown next to a result made without AI. */
export const OFFLINE_NOTE = "L'IA ne répond pas : voici une version faite sans IA, avec des règles simples.";

/** Generic micro-steps, the first one tiny. */
export function offlineSteps(name: string): string[] {
  return [
    `Ouvrir ou sortir ce qu'il faut pour « ${name} »`,
    "Mettre un minuteur de 10 minutes",
    "Faire la toute première action, même minuscule",
    "Continuer jusqu'à la sonnerie, sans viser la perfection",
    "Noter où tu t'arrêtes pour reprendre facilement",
  ];
}

interface PlanTask {
  id: string;
  name: string;
  important: boolean;
  urgent: boolean;
  estimate?: number;
  due?: string;
}

/**
 * Week plan with the same rules as the AI coach: Eisenhower order, due dates first,
 * estimates × 1.5, 70 % of the free hours, at most 9 tasks a day (rule 1-3-5).
 */
export function offlineWeekPlan(days: { date: string; hours: number }[], tasks: PlanTask[]) {
  const rank = (t: PlanTask) => (t.urgent && t.important ? 0 : t.important ? 1 : t.urgent ? 2 : 3);
  const order = [...tasks].sort((a, b) => rank(a) - rank(b) || (a.due ?? "9999").localeCompare(b.due ?? "9999"));
  const plan = days.map((d) => ({ date: d.date, left: d.hours * 60 * FILL, taskIds: [] as string[] }));
  const later: { taskId: string; reason: string }[] = [];

  for (const t of order) {
    if (rank(t) === 3) {
      later.push({ taskId: t.id, reason: "Ni urgente ni importante : à lâcher ou à garder pour plus tard." });
      continue;
    }
    const minutes = (t.estimate ?? DEFAULT_MIN) * BUFFER;
    // Before the due date if possible (a day early is better), else the first day with room.
    const fits = plan.filter((d) => d.left >= minutes && d.taskIds.length < 9);
    const beforeDue = t.due ? fits.filter((d) => d.date < t.due!) : [];
    const day = beforeDue.at(-1) ?? (t.due ? fits.find((d) => d.date === t.due) : undefined) ?? fits[0];
    if (!day) {
      later.push({ taskId: t.id, reason: "Plus de temps libre cette semaine." });
      continue;
    }
    day.taskIds.push(t.id);
    day.left -= minutes;
  }

  const planned = plan.reduce((n, d) => n + d.taskIds.length, 0);
  return {
    summary: `${OFFLINE_NOTE} ${planned} tâche${planned > 1 ? "s" : ""} placée${planned > 1 ? "s" : ""}, ${later.length} mise${later.length > 1 ? "s" : ""} de côté.`,
    days: plan.map((d) => ({
      date: d.date,
      taskIds: d.taskIds,
      tip: d.taskIds.length ? "Commence par la première tâche, c'est la plus prioritaire." : "Pas de tâche prévue : profite pour souffler.",
    })),
    later,
    advice: [
      "Les temps sont multipliés par 1,5 et seuls 70 % de tes heures libres sont remplis, pour laisser de la place aux imprévus.",
      "Refais le plan avec l'IA quand elle répond à nouveau, pour des conseils adaptés.",
    ],
  };
}

/** Day report from the journal totals compared to the daily targets. */
export function offlineReport(entries: JournalEntry[], targets: Nutrients, missing: string[], trained: boolean) {
  const total = entries.reduce(
    (s, e) => ({ kcal: s.kcal + (e.nutrients?.kcal ?? 0), protein: s.protein + (e.nutrients?.protein ?? 0) }),
    { kcal: 0, protein: 0 },
  );
  const pct = (v: number, goal: number) => (goal ? Math.round((v / goal) * 100) : 0);
  const kcal = pct(total.kcal, targets.kcal);
  const protein = pct(total.protein, targets.protein);
  const wins: string[] = [];
  const improve: string[] = [];
  if (entries.length) wins.push(`${entries.length} repas ou aliment${entries.length > 1 ? "s" : ""} noté${entries.length > 1 ? "s" : ""} dans le journal.`);
  if (trained) wins.push("Une séance de sport faite aujourd'hui.");
  if (targets.protein && protein >= 90) wins.push("Protéines atteintes.");
  if (targets.protein && protein < 90) improve.push(`Ajoute une source de protéines (${Math.round(targets.protein - total.protein)} g manquants).`);
  if (targets.kcal && kcal > 110) improve.push("Calories au-dessus de l'objectif : allège un peu le prochain repas.");
  if (targets.kcal && kcal < 80 && entries.length) improve.push("Calories basses : vérifie que tout est noté, ou ajoute une collation.");
  if (missing.length && entries.length) improve.push(`Repas non notés : ${missing.join(", ")}.`);
  return {
    summary: `${OFFLINE_NOTE} ${targets.kcal ? `Calories : ${kcal} % de l'objectif` : `${Math.round(total.kcal)} kcal`}${
      targets.protein ? `, protéines : ${protein} %` : ""
    }.`,
    wins: wins.slice(0, 3),
    improve: improve.slice(0, 3),
    tomorrow: missing.length ? "Note chaque repas juste après l'avoir mangé." : "Garde le même rythme demain.",
  };
}
