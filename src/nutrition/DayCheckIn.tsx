import { ENERGY_LEVELS, useEnergy, useWater, WATER_GOAL } from "./checkin";

/**
 * Two taps a day for the weekly review: glasses of water drunk and how much energy I had.
 * Both are kept per day, so a past day can be filled in later.
 */
export function DayCheckIn({ date }: { date: string }) {
  const [water, setWater] = useWater();
  const [energy, setEnergy] = useEnergy();
  const glasses = water[date] ?? 0;
  const level = energy[date];

  const setGlasses = (n: number) =>
    setWater((all) => {
      const next = { ...all };
      if (n > 0) next[date] = n;
      else delete next[date];
      return next;
    });

  return (
    <div className="card stack" aria-label="Eau et énergie">
      <div className="row between">
        <h2>Eau</h2>
        <span className={glasses >= WATER_GOAL ? "pill ok" : "pill"}>
          {glasses} / {WATER_GOAL} verres
        </span>
      </div>
      <div className="row">
        <button type="button" onClick={() => setGlasses(Math.max(glasses - 1, 0))} disabled={glasses === 0} aria-label="Retirer un verre">
          −
        </button>
        <span className="water-glasses" aria-hidden="true">
          {"💧".repeat(Math.min(glasses, WATER_GOAL))}
          {glasses > WATER_GOAL ? ` +${glasses - WATER_GOAL}` : ""}
        </span>
        <button type="button" className="primary" onClick={() => setGlasses(glasses + 1)}>
          + 1 verre
        </button>
      </div>

      <span className="label" id={`energy-${date}`}>Mon énergie aujourd'hui</span>
      <div className="row wrap" role="group" aria-labelledby={`energy-${date}`}>
        {ENERGY_LEVELS.map((l) => (
          <button
            key={l.value}
            type="button"
            className="chip"
            aria-pressed={level === l.value}
            onClick={() =>
              setEnergy((all) => {
                const next = { ...all };
                if (level === l.value) delete next[date];
                else next[date] = l.value;
                return next;
              })
            }
          >
            {l.emoji} {l.label}
          </button>
        ))}
      </div>
    </div>
  );
}
