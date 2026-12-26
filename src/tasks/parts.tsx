import { useState, type ReactNode } from "react";
import { shiftDate, today } from "../lib/storage";
import { PRIORITIES, type CuTask, type Domain } from "./types";
import { dayOf, dueLabel, isOnHold, msOf, navigate, useTasksState } from "./useTasks";

/** Code screen, setup message or errors, then the screen itself. */
export function Gate({ children }: { children: ReactNode }) {
  const t = useTasksState();
  const [code, setCode] = useState("");
  if (!t.code || t.error?.kind === "code") {
    return (
      <form
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim()) t.saveCode(code.trim());
        }}
      >
        <h2>Relier ClickUp</h2>
        <p className="small muted">
          Entre le code d'accès de l'app (celui mis dans Vercel sous TDAF_ACCESS_CODE). Il est gardé sur ce téléphone.
        </p>
        {t.error?.kind === "code" && t.code && <p className="error">Ce code n'est pas le bon.</p>}
        <input type="password" value={code} onChange={(e) => setCode(e.target.value)} aria-label="Code d'accès" placeholder="Code d'accès" />
        <button className="primary" disabled={t.loading}>{t.loading ? "Connexion…" : "Relier"}</button>
      </form>
    );
  }
  if (t.error?.kind === "setup") {
    return (
      <div className="card stack tight">
        <h2>ClickUp pas encore configuré</h2>
        <p className="small">{t.error.message}</p>
      </div>
    );
  }
  return (
    <>
      {t.error && <p className="error">{t.error.message}</p>}
      {children}
    </>
  );
}

export function DomainFilter() {
  const t = useTasksState();
  const options: { id: Domain | "all"; label: string }[] = [
    { id: "all", label: "Tout" },
    { id: "pro", label: "Pro" },
    { id: "perso", label: "Perso" },
  ];
  return (
    <div className="row" role="group" aria-label="Pro ou perso">
      {options.map((o) => (
        <button key={o.id} type="button" className="chip" aria-pressed={t.domainFilter === o.id} onClick={() => t.setDomainFilter(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SyncLine() {
  const t = useTasksState();
  return (
    <p className="small muted row between">
      <span>
        {t.loading
          ? "Synchronisation avec ClickUp…"
          : t.syncedAt
            ? `ClickUp synchronisé à ${new Date(t.syncedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`
            : ""}
      </span>
      <button className="link" onClick={t.refresh} disabled={t.loading}>Actualiser</button>
    </p>
  );
}

export function TaskRow({ task, showList = true }: { task: CuTask; showList?: boolean }) {
  const t = useTasksState();
  const starred = t.top3.includes(task.id);
  const due = dueLabel(task.due);
  const late = task.due && dayOf(task.due) < today();
  const prio = task.priority && task.priority !== "normal" ? PRIORITIES.find((p) => p.id === task.priority)?.label : "";
  const subtasks = t.tasks.filter((x) => x.parent === task.id);
  const [moving, setMoving] = useState(false);
  return (
    <div className={task.closed ? "task-row done" : "task-row"}>
      <button
        className={task.closed ? "task-check checked" : "task-check"}
        aria-label={task.closed ? `Rouvrir « ${task.name} »` : `Terminer « ${task.name} »`}
        onClick={() => t.complete(task, !task.closed)}
      >
        {task.closed ? "✓" : ""}
      </button>
      <button
        className="task-main"
        onClick={() => {
          t.setFocusId(task.id);
          navigate("tasks", "now");
        }}
      >
        <span className="task-name">{task.name}</span>
        <span className="small muted">
          {[
            showList && t.pathOf(task),
            due && <span key="d" className={late ? "late" : undefined}>{due}</span>,
            prio && <span key="p" className={`prio ${task.priority}`}>{prio}</span>,
            subtasks.length > 0 && `${subtasks.filter((s) => s.closed).length}/${subtasks.length} étapes`,
          ]
            .filter(Boolean)
            .flatMap((x, i) => (i ? [" · ", x] : [x]))}
        </span>
      </button>
      <span className="task-actions">
        {!task.closed && (
          <>
            <button className="link" onClick={() => setMoving(!moving)} aria-expanded={moving}>
              Décaler
            </button>
            <button className="link" onClick={() => t.hold(task, !isOnHold(task))} aria-pressed={isOnHold(task)}>
              {isOnHold(task) ? "Reprendre" : "Mettre en attente"}
            </button>
          </>
        )}
      </span>
      <button
        className={starred ? "task-star on" : "task-star"}
        aria-label={starred ? "Retirer du top 3" : "Mettre dans le top 3 du jour"}
        aria-pressed={starred}
        onClick={() => t.toggleTop3(task.id)}
      >
        {starred ? "★" : "☆"}
      </button>
      {moving && <DueEditor task={task} onDone={() => setMoving(false)} />}
    </div>
  );
}

/** Monday after the given day (YYYY-MM-DD). */
function nextMonday(day: string) {
  const wd = new Date(`${day}T12:00:00`).getDay(); // 0 = dimanche
  return shiftDate(day, ((8 - wd) % 7) || 7);
}

/** Moves a task to a chosen day: quick choices, a date field, or no date. */
export function DueEditor({ task, onDone }: { task: CuTask; onDone?: () => void }) {
  const t = useTasksState();
  const d = today();
  const [day, setDay] = useState(task.due ? dayOf(task.due) : shiftDate(d, 1));
  const [error, setError] = useState("");
  const moveTo = async (target: string | null) => {
    setError("");
    try {
      await t.update(task, { due: target ? msOf(target) : null });
      onDone?.();
    } catch {
      setError("ClickUp n'a pas pris le changement. Réessaie.");
    }
  };
  const quick = [
    { label: "Demain", day: shiftDate(d, 1) },
    { label: "Lundi prochain", day: nextMonday(d) },
    { label: "Dans 1 semaine", day: shiftDate(d, 7) },
  ];
  return (
    <div className="task-due-editor stack tight">
      <span className="small muted">Décaler « {task.name} » au…</span>
      <div className="row wrap">
        {quick.map((q) => (
          <button key={q.label} className="chip" onClick={() => moveTo(q.day)}>{q.label}</button>
        ))}
      </div>
      <form
        className="row wrap"
        onSubmit={(e) => {
          e.preventDefault();
          if (day) moveTo(day);
        }}
      >
        <input type="date" value={day} min={d} onChange={(e) => setDay(e.target.value)} aria-label="Nouvelle date" />
        <button type="submit" className="primary" disabled={!day}>Décaler à cette date</button>
      </form>
      <div className="row wrap">
        {task.due && <button className="link" onClick={() => moveTo(null)}>Retirer la date</button>}
        {onDone && <button className="link" onClick={onDone}>Annuler</button>}
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
