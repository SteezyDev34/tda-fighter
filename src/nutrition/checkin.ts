import { usePersisted } from "./useNutrition";

/** Glasses of water a day (250 ml each): about 2 litres. */
export const WATER_GOAL = 8;

export const ENERGY_LEVELS = [
  { value: 1, emoji: "🪫", label: "À plat" },
  { value: 2, emoji: "😴", label: "Fatigué" },
  { value: 3, emoji: "🙂", label: "Correct" },
  { value: 4, emoji: "💪", label: "En forme" },
  { value: 5, emoji: "⚡", label: "Au top" },
] as const;

/** Water and energy, one number per day ("YYYY-MM-DD" → value). */
export type DayValues = Record<string, number>;

export const useWater = () => usePersisted<DayValues>("water", {});
export const useEnergy = () => usePersisted<DayValues>("energy", {});
