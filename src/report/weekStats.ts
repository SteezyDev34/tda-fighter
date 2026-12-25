// Weekly food review: figures computed in the app from the journal, water, energy and sport.
// The AI only comments on them; without AI, offlineWeekReview gives simple advice from the same figures.

import { OFFLINE_NOTE } from "../lib/offline";
import { shiftDate } from "../lib/storage";
import { WATER_GOAL, type DayValues } from "../nutrition/checkin";
import { MEAL_SLOTS, type JournalEntry, type MealSlot, type Nutrients } from "../nutrition/types";
import type { SportSession } from "../sport/types";

export interface WeekDay {
  date: string;
  /** Meals with at least one food logged. */
  slots: MealSlot[];
  kcal: number;
  protein: number;
  /** Glasses of water, undefined when not entered. */
  water?: number;
  /** 1 to 5, undefined when not entered. */
  energy?: number;
  trained: boolean;
}

export interface WeekStats {
  start: string;
  end: string;
  days: WeekDay[];
  /** Days with at least one food logged. */
  loggedDays: number;
  /** Meals logged out of 5 per logged day. */
  mealsLogged: number;
  /** Per meal: how many logged days it was missing. */
  skipped: { slot: MealSlot; label: string; count: number }[];
  /** Days with 4 or 5 meals logged. */
  regularDays: number;
  /** Averages over logged days only (an empty day is not a day without food). */
  avgKcal: number;
  avgProtein: number;
  waterDays: number;
  avgWater: number;
  waterGoalDays: number;
  energyDays: number;
  avgEnergy: number;
  sportDays: number;
  /** Average energy on days with and without sport, when both are known. */
  energySport?: number;
  energyRest?: number;
  /** Average energy on regular days (4-5 meals) and irregular logged days. */
  energyRegular?: number;
  energyIrregular?: number;
}

const avg = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** The 7 days ending on `end` (included). */
export function computeWeek(
  end: string,
  journal: JournalEntry[],
  sessions: SportSession[],
  water: DayValues,
  energy: DayValues,
): WeekStats {
  const start = shiftDate(end, -6);
  const days: WeekDay[] = Array.from({ length: 7 }, (_, i) => {
    const date = shiftDate(start, i);
    const eaten = journal.filter((e) => e.date === date);
    return {
      date,
      slots: MEAL_SLOTS.filter((m) => eaten.some((e) => e.slot === m.id)).map((m) => m.id),
      kcal: Math.round(eaten.reduce((s, e) => s + (e.nutrients?.kcal ?? 0), 0)),
      protein: Math.round(eaten.reduce((s, e) => s + (e.nutrients?.protein ?? 0), 0)),
      water: water[date],
      energy: energy[date],
      trained: sessions.some((s) => s.date === date),
    };
  });

  const logged = days.filter((d) => d.slots.length > 0);
  const regular = logged.filter((d) => d.slots.length >= 4);
  const irregular = logged.filter((d) => d.slots.length < 4);
  const withWater = days.filter((d) => d.water !== undefined);
  const withEnergy = days.filter((d) => d.energy !== undefined);
  const energyOf = (list: WeekDay[]) => list.filter((d) => d.energy !== undefined).map((d) => d.energy!);
  const sportEnergy = energyOf(days.filter((d) => d.trained));
  const restEnergy = energyOf(days.filter((d) => !d.trained));
  const regularEnergy = energyOf(regular);
  const irregularEnergy = energyOf(irregular);

  return {
    start,
    end,
    days,
    loggedDays: logged.length,
    mealsLogged: logged.reduce((n, d) => n + d.slots.length, 0),
    skipped: MEAL_SLOTS.map((m) => ({ slot: m.id, label: m.label, count: logged.filter((d) => !d.slots.includes(m.id)).length }))
      .filter((s) => s.count > 0)
      .sort((a, b) => b.count - a.count),
    regularDays: regular.length,
    avgKcal: Math.round(avg(logged.map((d) => d.kcal))),
    avgProtein: Math.round(avg(logged.map((d) => d.protein))),
    waterDays: withWater.length,
    avgWater: round1(avg(withWater.map((d) => d.water!))),
    waterGoalDays: withWater.filter((d) => d.water! >= WATER_GOAL).length,
    energyDays: withEnergy.length,
    avgEnergy: round1(avg(withEnergy.map((d) => d.energy!))),
    sportDays: days.filter((d) => d.trained).length,
    // A comparison needs both sides, or it says nothing.
    ...(sportEnergy.length && restEnergy.length
      ? { energySport: round1(avg(sportEnergy)), energyRest: round1(avg(restEnergy)) }
      : {}),
    ...(regularEnergy.length && irregularEnergy.length
      ? { energyRegular: round1(avg(regularEnergy)), energyIrregular: round1(avg(irregularEnergy)) }
      : {}),
  };
}

export interface WeekReview {
  summary: string;
  /** What the figures show, in plain words. */
  trends: string[];
  /** 1 to 3 small actions, without guilt. */
  advice: string[];
  /** The one thing to focus on next week. */
  focus: string;
}

/** Plain text of the figures, sent to the AI so it comments on numbers the app computed. */
export function describeWeek(s: WeekStats, targets: Nutrients) {
  const dayLine = (d: WeekDay) =>
    `- ${d.date} : ${d.slots.length}/5 repas notés${d.slots.length ? ` (${d.kcal} kcal, ${d.protein} g protéines)` : ""}` +
    `, eau ${d.water ?? "non notée"}${d.water !== undefined ? " verres" : ""}` +
    `, énergie ${d.energy ? `${d.energy}/5` : "non notée"}` +
    `, ${d.trained ? "séance de sport" : "pas de sport"}`;
  const lines = [
    `Semaine du ${s.start} au ${s.end}.`,
    `Jours avec le journal rempli : ${s.loggedDays}/7. Repas notés : ${s.mealsLogged} sur ${s.loggedDays * 5} possibles ces jours-là.`,
    `Jours réguliers (4 ou 5 repas notés) : ${s.regularDays}.`,
    s.skipped.length
      ? `Repas les plus souvent absents les jours notés : ${s.skipped.map((x) => `${x.label.toLowerCase()} ${x.count} fois`).join(", ")}.`
      : "Aucun repas absent les jours notés.",
    s.loggedDays
      ? `Moyenne les jours notés : ${s.avgKcal} kcal (objectif ${targets.kcal}), ${s.avgProtein} g protéines (objectif ${targets.protein}).`
      : "",
    s.waterDays
      ? `Eau : ${s.avgWater} verres par jour en moyenne sur ${s.waterDays} jours notés, objectif de ${WATER_GOAL} atteint ${s.waterGoalDays} jours.`
      : "Eau : rien de noté cette semaine.",
    s.energyDays ? `Énergie : ${s.avgEnergy}/5 en moyenne sur ${s.energyDays} jours notés.` : "Énergie : rien de noté cette semaine.",
    `Jours avec sport : ${s.sportDays}.`,
    s.energySport !== undefined ? `Énergie les jours de sport : ${s.energySport}/5, les jours sans : ${s.energyRest}/5.` : "",
    s.energyRegular !== undefined
      ? `Énergie les jours réguliers : ${s.energyRegular}/5, les jours avec moins de 4 repas notés : ${s.energyIrregular}/5.`
      : "",
    "Détail par jour :",
    ...s.days.map(dayLine),
  ];
  return lines.filter(Boolean).join("\n");
}

/** Review from the figures alone, when neither Claude Code nor the API answers. */
export function offlineWeekReview(s: WeekStats, targets: Nutrients): WeekReview {
  const f = (v: number | undefined) => (v ?? 0).toLocaleString("fr-FR");
  const trends: string[] = [];
  const advice: string[] = [];

  if (s.loggedDays === 0) {
    return {
      summary: `${OFFLINE_NOTE} Rien n'est noté dans le journal cette semaine, il n'y a pas encore de tendance à lire.`,
      trends: [],
      advice: ["Note juste un repas par jour pour commencer : c'est déjà assez pour voir une tendance."],
      focus: "Noter au moins un repas chaque jour.",
    };
  }

  trends.push(`${s.loggedDays} jour${s.loggedDays > 1 ? "s" : ""} sur 7 avec le journal rempli, dont ${s.regularDays} avec 4 ou 5 repas.`);
  const most = s.skipped[0];
  if (most && most.count >= 2) {
    trends.push(`Repas le plus souvent absent : ${most.label.toLowerCase()} (${most.count} jours sur ${s.loggedDays}).`);
    advice.push(`${most.label} : prévois quelque chose de tout prêt, à attraper sans cuisiner, pour ne plus le sauter.`);
  }
  if (s.energySport !== undefined && s.energyRest !== undefined) {
    trends.push(`Énergie : ${f(s.energySport)}/5 les jours de sport, ${f(s.energyRest)}/5 les autres jours.`);
  }
  if (s.energyRegular !== undefined && s.energyIrregular !== undefined && s.energyRegular > s.energyIrregular) {
    trends.push(`Tu as plus d'énergie les jours où tu manges régulièrement (${f(s.energyRegular)}/5 contre ${f(s.energyIrregular)}/5).`);
  }

  if (targets.protein && s.avgProtein < targets.protein * 0.85) {
    trends.push(`Protéines : ${f(s.avgProtein)} g par jour en moyenne pour un objectif de ${targets.protein} g.`);
    advice.push("Ajoute une source de protéines à une collation (skyr, œufs, fromage blanc).");
  }
  if (s.waterDays) {
    trends.push(`Eau : ${f(s.avgWater)} verres par jour en moyenne, objectif atteint ${s.waterGoalDays} jour${s.waterGoalDays > 1 ? "s" : ""}.`);
    if (s.avgWater < WATER_GOAL) advice.push("Garde une bouteille d'eau visible sur ton bureau et bois un verre à chaque repas.");
  }
  return {
    summary: `${OFFLINE_NOTE} ${s.mealsLogged} repas notés cette semaine.`,
    trends: trends.slice(0, 5),
    advice: advice.slice(0, 3),
    focus: most && most.count >= 2 ? `Ne plus sauter ce repas : ${most.label.toLowerCase()}.` : "Garder le même rythme la semaine prochaine.",
  };
}
