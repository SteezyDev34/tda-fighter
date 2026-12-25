import { useState } from "react";
import { shiftDate, today } from "../lib/storage";
import { ENERGY_LEVELS, useEnergy, useWater, WATER_GOAL } from "../nutrition/checkin";
import { MEAL_SLOTS } from "../nutrition/types";
import { usePersisted, type NutritionState } from "../nutrition/useNutrition";
import type { SportSession } from "../sport/types";
import { computeWeek, describeWeek, offlineWeekReview, type WeekReview } from "./weekStats";

const dayName = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", "");
const dayLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
/** French numbers: "6,3", "1 533". */
const n = (v: number | undefined) => (v ?? 0).toLocaleString("fr-FR");
const energyEmoji = (v?: number) => ENERGY_LEVELS.find((l) => l.value === v)?.emoji ?? "·";

export function WeekReviewPage({ profile, journal }: NutritionState) {
  const [sessions] = usePersisted<SportSession[]>("sport-sessions", []);
  const [water] = useWater();
  const [energy] = useEnergy();
  const [reviews, setReviews] = usePersisted<Record<string, WeekReview & { at: string }>>("week-reviews", {});
  // The week shown ends on this day: today by default, then 7 days back at a time.
  const [end, setEnd] = useState(today());
  const [loading, setLoading] = useState(false);

  const stats = computeWeek(end, journal, sessions, water, energy);
  const review = reviews[end];
  const isCurrent = end === today();

  const generate = async () => {
    setLoading(true);
    const weekJournal = journal.filter((e) => e.date >= stats.start && e.date <= stats.end);
    try {
      const res = await fetch("/api/daily-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "week", figures: describeWeek(stats, profile.targets), profile, journal: weekJournal }),
      });
      if (!res.ok) throw new Error(await res.text());
      const r = (await res.json()) as WeekReview;
      setReviews((all) => ({ ...all, [end]: { ...r, at: new Date().toISOString() } }));
    } catch {
      // Neither Claude Code nor the API answered: a review from the figures, without AI.
      setReviews((all) => ({ ...all, [end]: { ...offlineWeekReview(stats, profile.targets), at: new Date().toISOString() } }));
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="stack">
      <h1>Bilan de la semaine</h1>

      <div className="row between">
        <button type="button" onClick={() => setEnd(shiftDate(end, -7))} aria-label="Semaine précédente">←</button>
        <strong>
          {dayLabel(stats.start)} – {dayLabel(stats.end)}
        </strong>
        <button type="button" onClick={() => setEnd(shiftDate(end, 7))} disabled={isCurrent} aria-label="Semaine suivante">→</button>
      </div>

      <div className="card stack">
        <div className="row between">
          <h2>Régularité des repas</h2>
          <span className="pill">{stats.loggedDays} / 7 jours notés</span>
        </div>
        <div className="week-grid" role="table" aria-label="Repas notés par jour">
          <div role="row" className="week-grid-row">
            <span role="columnheader" />
            {stats.days.map((d) => (
              <span role="columnheader" key={d.date} className="label">{dayName(d.date)}</span>
            ))}
          </div>
          {MEAL_SLOTS.map((m) => (
            <div role="row" className="week-grid-row" key={m.id}>
              <span role="rowheader" className="small">{m.label}</span>
              {stats.days.map((d) => {
                const done = d.slots.includes(m.id);
                const blank = d.slots.length === 0;
                return (
                  <span
                    role="cell"
                    key={d.date}
                    className={done ? "week-dot done" : blank ? "week-dot" : "week-dot skipped"}
                    aria-label={done ? "noté" : blank ? "journal vide" : "pas noté"}
                  />
                );
              })}
            </div>
          ))}
        </div>
        <p className="small muted">
          {stats.loggedDays === 0
            ? "Rien de noté cette semaine."
            : `${stats.regularDays} jour${stats.regularDays > 1 ? "s" : ""} avec 4 ou 5 repas notés.` +
              (stats.skipped.length ? ` Repas le plus souvent absent : ${stats.skipped[0].label.toLowerCase()} (${stats.skipped[0].count} fois).` : " Aucun repas sauté.")}
        </p>
        {stats.loggedDays > 0 && (
          <p className="small muted">
            En moyenne les jours notés : {n(stats.avgKcal)} kcal (objectif {n(profile.targets.kcal)}) et {n(stats.avgProtein)} g de protéines (objectif{" "}
            {n(profile.targets.protein)}).
          </p>
        )}
      </div>

      <div className="card stack tight">
        <div className="row between">
          <h2>Hydratation</h2>
          {stats.waterDays > 0 && <span className="pill">{n(stats.avgWater)} verres / jour</span>}
        </div>
        <div className="week-strip">
          {stats.days.map((d) => (
            <span key={d.date} className="week-strip-day">
              <span className="label">{dayName(d.date)}</span>
              <span className={d.water !== undefined && d.water >= WATER_GOAL ? "pill ok" : "pill"}>{d.water ?? "–"}</span>
            </span>
          ))}
        </div>
        <p className="small muted">
          {stats.waterDays === 0
            ? "Aucun verre noté. Ajoute-les dans le journal du jour (bouton « + 1 verre »)."
            : `Objectif de ${WATER_GOAL} verres atteint ${stats.waterGoalDays} jour${stats.waterGoalDays > 1 ? "s" : ""} sur ${stats.waterDays} notés.`}
        </p>
      </div>

      <div className="card stack tight">
        <div className="row between">
          <h2>Énergie et sport</h2>
          {stats.energyDays > 0 && <span className="pill">{n(stats.avgEnergy)} / 5</span>}
        </div>
        <div className="week-strip">
          {stats.days.map((d) => (
            <span key={d.date} className="week-strip-day">
              <span className="label">{dayName(d.date)}</span>
              <span aria-label={d.energy ? `énergie ${d.energy} sur 5` : "énergie non notée"}>{energyEmoji(d.energy)}</span>
              <span className="small" aria-label={d.trained ? "séance de sport" : "pas de sport"}>{d.trained ? "🏋️" : ""}</span>
            </span>
          ))}
        </div>
        <p className="small muted">
          {stats.sportDays} jour{stats.sportDays > 1 ? "s" : ""} avec sport.
          {stats.energySport !== undefined && ` Énergie : ${n(stats.energySport)}/5 les jours de sport, ${n(stats.energyRest)}/5 les autres.`}
          {stats.energyRegular !== undefined &&
            ` ${n(stats.energyRegular)}/5 les jours réguliers, ${n(stats.energyIrregular)}/5 quand des repas manquent.`}
          {stats.energyDays === 0 && " Note ton énergie dans le journal du jour pour voir le lien avec tes repas et le sport."}
        </p>
      </div>

      <div className="card stack">
        <h2>Les conseils du coach</h2>
        {review ? (
          <>
            <p>{review.summary}</p>
            {review.trends.length > 0 && (
              <div className="stack tight">
                <span className="label">Tendances</span>
                <ul className="session-exercises">
                  {review.trends.map((t) => <li key={t}>{t}</li>)}
                </ul>
              </div>
            )}
            {review.advice.length > 0 && (
              <div className="stack tight">
                <span className="label">À essayer</span>
                <ul className="session-exercises">
                  {review.advice.map((a) => <li key={a}>{a}</li>)}
                </ul>
              </div>
            )}
            <div className="stack tight">
              <span className="label">La semaine prochaine</span>
              <p className="m0"><strong>{review.focus}</strong></p>
            </div>
            <button onClick={generate} disabled={loading}>
              {loading ? "Le coach relit ta semaine…" : "Refaire le bilan"}
            </button>
          </>
        ) : (
          <>
            <p className="small muted">
              Le coach lit les chiffres de la semaine et ton journal, et te donne des conseils tirés de tes tendances, sans te juger.
            </p>
            <button className="primary" onClick={generate} disabled={loading || stats.loggedDays === 0}>
              {loading ? "Le coach relit ta semaine…" : "Faire le bilan de la semaine"}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
