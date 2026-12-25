import { useState } from "react";
import { today } from "../lib/storage";
import { Agenda } from "../lib/Agenda";
import { DailyIntake } from "./DailyIntake";
import { DayCheckIn } from "./DayCheckIn";
import { FoodPicker } from "./FoodPicker";
import { MEAL_SLOTS, NUTRIENTS, type JournalEntry, type LoggedMeal, type MealSlot, type Nutrients } from "./types";
import type { NutritionState } from "./useNutrition";

/** Guess the meal slot from the current hour so logging is one step. */
function currentSlot(): MealSlot {
  const h = new Date().getHours();
  if (h < 10) return "breakfast";
  if (h < 12) return "morning_snack";
  if (h < 15) return "lunch";
  if (h < 18) return "afternoon_snack";
  return "dinner";
}

/** Hour after which a meal counts as passed, for the gentle reminder. */
const SLOT_END: Record<MealSlot, number> = { breakfast: 10, morning_snack: 12, lunch: 15, afternoon_snack: 18, dinner: 22 };

const macroLine = ({ nutrients: n }: JournalEntry) =>
  `${Math.round(n.kcal)} kcal · P ${Math.round(n.protein)} g · G ${Math.round(n.carbs)} g · L ${Math.round(n.fat)} g`;

/** Calories eaten each day, shown in the agenda. */
function kcalByDay(journal: JournalEntry[]) {
  const kcal = new Map<string, number>();
  for (const e of journal) kcal.set(e.date, (kcal.get(e.date) ?? 0) + e.nutrients.kcal);
  return new Map([...kcal].filter(([, k]) => Math.round(k) > 0).map(([d, k]) => [d, String(Math.round(k))]));
}

/** The generated meal a group of lines comes from, with the AI's recipe and explanation. */
function GeneratedMeal({ logged }: { logged: LoggedMeal }) {
  const [open, setOpen] = useState(false);
  const m = logged.meal;
  return (
    <div className="stack tight">
      <div className="row between">
        <strong>{m.name}</strong>
        <button className="link" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? "Masquer" : "Recette et explication"}
        </button>
      </div>
      {m.apports && <span className="pill ok start">{m.apports}</span>}
      {open && (
        <div className="stack tight small">
          <p className="muted">{m.why}</p>
          <ul>
            {m.ingredients.map((ing, k) => (
              <li key={k}>{ing.quantity} {ing.item}</li>
            ))}
          </ul>
          <ol>
            {m.steps.map((s, k) => <li key={k}>{s}</li>)}
          </ol>
        </div>
      )}
    </div>
  );
}

/** Corrects a line's calories and macros by hand. */
function EditEntry({ entry, onSave, onClose }: { entry: JournalEntry; onSave: (n: Nutrients) => void; onClose: () => void }) {
  const [values, setValues] = useState<Nutrients>(entry.nutrients);
  return (
    <form
      className="stack tight"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(values);
        onClose();
      }}
    >
      <div className="row wrap">
        {NUTRIENTS.map((n) => (
          <label key={n.key} className="stack tight">
            <span className="small">{n.label} ({n.unit})</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={Math.round(values[n.key] * 10) / 10}
              onChange={(e) => setValues({ ...values, [n.key]: Number(e.target.value) || 0 })}
            />
          </label>
        ))}
      </div>
      <div className="row">
        <button className="primary">Enregistrer</button>
        <button type="button" className="link" onClick={onClose}>Annuler</button>
      </div>
    </form>
  );
}

/** Saves the foods of one meal under a name, to log them again in one tap. */
function SaveMeal({ entries, onSave }: { entries: JournalEntry[]; onSave: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  if (entries.length < 2) return null;
  if (!open) {
    return <button className="link" onClick={() => setOpen(true)}>Enregistrer ce repas</button>;
  }
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        onSave(name.trim());
        setOpen(false);
        setName("");
      }}
    >
      <input
        id={`meal-name-${entries[0].id}`}
        placeholder="Nom du repas, ex. : Petit-déj du matin"
        value={name}
        onChange={(e) => setName(e.target.value)}
        autoFocus
      />
      <button className="primary">OK</button>
    </form>
  );
}

export function JournalPage({
  journal,
  addEntries,
  removeEntry,
  updateEntry,
  recentFoods,
  rememberFood,
  customFoods,
  addCustomFood,
  loggedMeals,
  savedMeals,
  saveMeal,
  profile,
}: NutritionState) {
  const [slot, setSlot] = useState<MealSlot>(currentSlot);
  const [date, setDate] = useState(today);
  const [editing, setEditing] = useState<string | null>(null);
  const isToday = date === today();
  const todays = journal.filter((e) => e.date === date);
  const hour = new Date().getHours();
  const missed = MEAL_SLOTS.filter((m) => hour >= SLOT_END[m.id] && !todays.some((e) => e.slot === m.id));

  return (
    <section className="stack">
      <h1>{isToday ? "Journal du jour" : "Journal"}</h1>
      <Agenda date={date} marks={kcalByDay(journal)} onChange={setDate} />
      <DailyIntake entries={todays} targets={profile.targets} />
      <DayCheckIn date={date} />

      {isToday && missed.length > 0 && (
        <div className="card stack tight" role="status">
          <span>
            Petit rappel : {missed.length === 1 ? "ce repas n'est pas encore noté" : "ces repas ne sont pas encore notés"}. Pas de souci, ça prend un tap.
          </span>
          <div className="row wrap">
            {missed.map((m) => (
              <button key={m.id} type="button" className="chip" onClick={() => setSlot(m.id)}>
                Noter : {m.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="card stack">
        <label htmlFor="slot">Repas</label>
        <select id="slot" value={slot} onChange={(e) => setSlot(e.target.value as MealSlot)}>
          {MEAL_SLOTS.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
        <FoodPicker
          savedMeals={savedMeals}
          recentFoods={recentFoods}
          customFoods={customFoods}
          onCreateFood={addCustomFood}
          onUseFood={rememberFood}
          onAdd={(items) => addEntries(items.map((i) => ({ ...i, date, slot })))}
        />
      </div>

      {MEAL_SLOTS.map((s) => {
        const entries = todays.filter((e) => e.slot === s.id);
        return (
          <div key={s.id} className="card stack tight">
            <div className="row between">
              <strong>{s.label}</strong>
              <span className={entries.length ? "pill ok" : "pill"}>
                {entries.length ? "Noté" : "À noter"}
              </span>
            </div>
            {[...new Set(entries.map((e) => e.fromMeal ?? ""))].map((group) => {
              const logged = group ? loggedMeals.find((m) => m.id === group) : undefined;
              return (
                <div key={group || "free"} className="stack tight">
                  {logged && <GeneratedMeal logged={logged} />}
                  {entries
                    .filter((e) => (e.fromMeal ?? "") === group)
                    .map((e) => (
                      <div key={e.id} className="entry stack tight">
                        <div className="row between">
                          <span>{e.description}</span>
                          <span className="row">
                            <button className="link" onClick={() => setEditing(editing === e.id ? null : e.id)}>Corriger</button>
                            <button className="link" onClick={() => removeEntry(e.id)}>Retirer</button>
                          </span>
                        </div>
                        {editing === e.id ? (
                          <EditEntry entry={e} onSave={(n) => updateEntry(e.id, n)} onClose={() => setEditing(null)} />
                        ) : (
                          <span className="small muted">{macroLine(e)}</span>
                        )}
                      </div>
                    ))}
                </div>
              );
            })}
            <SaveMeal entries={entries} onSave={(name) => saveMeal(name, entries)} />
          </div>
        );
      })}
    </section>
  );
}
