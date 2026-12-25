import { useEffect, useRef, useState } from "react";
import { CHANGED_EVENT, load, save, shiftDate, today } from "../lib/storage";
import type { Food } from "./foods";
import {
  EMPTY_PROFILE,
  type JournalEntry,
  type LoggedMeal,
  type MealPlan,
  type Nutrients,
  type NutritionProfile,
  type RecentFood,
  type SavedMeal,
} from "./types";

export function usePersisted<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => load(key, fallback));
  // The default is not written: on a new device it must not overwrite the synced value.
  const written = useRef(JSON.stringify(value));
  useEffect(() => {
    const raw = JSON.stringify(value);
    if (raw === written.current) return;
    written.current = raw;
    save(key, value);
  }, [key, value]);

  // Reloads when the value arrives from another device.
  const fallbackRef = useRef(fallback);
  useEffect(() => {
    const reload = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== key) return;
      const next = load(key, fallbackRef.current);
      written.current = JSON.stringify(next);
      setValue(next);
    };
    window.addEventListener(CHANGED_EVENT, reload);
    return () => window.removeEventListener(CHANGED_EVENT, reload);
  }, [key]);
  return [value, setValue] as const;
}

export function useNutrition() {
  const [storedJournal, setJournal] = usePersisted<JournalEntry[]>("journal", []);
  const [storedProfile, setProfile] = usePersisted<NutritionProfile>("profile", EMPTY_PROFILE);
  const [plan, setPlan] = usePersisted<MealPlan | null>("plan", null);
  const [savedMeals, setSavedMeals] = usePersisted<SavedMeal[]>("saved-meals", []);
  const [recentFoods, setRecentFoods] = usePersisted<RecentFood[]>("recent-foods", []);
  const [customFoods, setCustomFoods] = usePersisted<Food[]>("custom-foods", []);
  const [loggedMeals, setLoggedMeals] = usePersisted<LoggedMeal[]>("logged-meals", []);

  // Profiles saved before targets existed get the default targets.
  const profile = { ...EMPTY_PROFILE, ...storedProfile };
  // Lines logged before the food database have no values: count them as zero.
  const journal = storedJournal.map((e) => ({
    ...e,
    nutrients: e.nutrients ?? { kcal: 0, protein: 0, carbs: 0, fat: 0 },
  }));

  const addEntries = (entries: Omit<JournalEntry, "id" | "createdAt">[]) =>
    setJournal((j) => [
      ...entries.map((e) => ({ ...e, id: crypto.randomUUID(), createdAt: new Date().toISOString() })),
      ...j,
    ]);

  /** The last food used goes to the top of the list, with its quantity. */
  const rememberFood = (food: Food, grams: number) =>
    setRecentFoods((r) =>
      [
        { food, lastGrams: grams, usedAt: new Date().toISOString() },
        ...r.filter((x) => x.food.id !== food.id),
      ].slice(0, 50),
    );

  const addCustomFood = (food: Omit<Food, "id" | "source">) => {
    const created: Food = { ...food, id: `custom:${crypto.randomUUID()}`, source: "custom" };
    setCustomFoods((f) => [created, ...f]);
    return created;
  };

  const addLoggedMeal = (meal: LoggedMeal) => setLoggedMeals((m) => [meal, ...m]);

  const removeEntry = (id: string) => setJournal((j) => j.filter((e) => e.id !== id));
  /** Hand correction of a line's apports. */
  const updateEntry = (id: string, nutrients: Nutrients) =>
    setJournal((j) => j.map((e) => (e.id === id ? { ...e, nutrients } : e)));

  const saveMeal = (name: string, entries: JournalEntry[]) =>
    setSavedMeals((m) => [
      {
        id: crypto.randomUUID(),
        name,
        items: entries.map(({ description, nutrients, food }) => ({ description, nutrients, food })),
      },
      ...m,
    ]);

  const deleteMeal = (id: string) => setSavedMeals((m) => m.filter((x) => x.id !== id));

  return {
    journal,
    addEntries,
    removeEntry,
    updateEntry,
    recentFoods,
    rememberFood,
    customFoods,
    addCustomFood,
    loggedMeals,
    addLoggedMeal,
    savedMeals,
    saveMeal,
    deleteMeal,
    profile,
    setProfile,
    plan,
    setPlan,
  };
}

export type NutritionState = ReturnType<typeof useNutrition>;

/** The last 14 days of the journal, sent to the AI as context. */
export function recentJournal(journal: JournalEntry[], days = 14) {
  const since = shiftDate(today(), -days);
  return journal.filter((e) => e.date >= since);
}
