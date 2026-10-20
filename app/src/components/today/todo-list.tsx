"use client";

/**
 * « À faire » (choix de Ben du 17/10) : écrire une ligne, la cocher, rien de fancy.
 * Les tâches AUTO (relance due, dossier prêt, réponse à traiter, date limite demain…) sont en
 * tête, marquées d'un éclair discret ; elles disparaissent quand la chose est faite. Cocher une
 * tâche : la case se remplit, le texte se barre, la ligne se replie (≈ ½ s) et rejoint
 * « Terminées ». Mouvement réduit : instantané.
 */
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Icon } from "@/components/ui/icons";
import { OfferLink } from "@/components/ui/offer-link";
import { remainingLabel } from "@/lib/dashboard";
import { openAutoTasks, splitItems, staleAcks, TODO_TEXT_MAX, type AutoTask } from "@/lib/todo";
import type { Todos } from "./use-todos";

/** Durée pendant laquelle une ligne cochée reste à sa place (case, rature, repli). */
const LEAVE_MS = 560;

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function TodoList({ todos, autos, today, nowIso, onOpen }: { todos: Todos; autos: AutoTask[]; today: string; nowIso: string; onOpen: (t: AutoTask) => void }) {
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");
  // Lignes cochées à l'instant : encore affichées le temps de se replier.
  const [leaving, setLeaving] = useState<Set<string>>(() => new Set());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const t = timers.current;
    return () => t.forEach(clearTimeout);
  }, []);

  const { open, done } = useMemo(() => splitItems(todos.state.items), [todos.state.items]);
  const openAutos = useMemo(() => openAutoTasks(autos, todos.state.acks), [autos, todos.state.acks]);
  const leavingAutos = useMemo(() => autos.filter((t) => leaving.has(t.key) && todos.state.acks[t.key]), [autos, leaving, todos.state.acks]);
  const shownAutos = useMemo(() => [...openAutos, ...leavingAutos].sort((a, b) => autos.indexOf(a) - autos.indexOf(b)), [openAutos, leavingAutos, autos]);
  const shownOpen = useMemo(
    () => [...open, ...done.filter((i) => leaving.has(i.id))].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [open, done, leaving],
  );
  const doneShown = done.filter((i) => !leaving.has(i.id));
  const count = openAutos.length + open.length;

  // Les clés vues d'une tâche disparue depuis un mois sont oubliées (la liste reste petite).
  const { ready, forget } = todos;
  const acks = todos.state.acks;
  useEffect(() => {
    if (!ready) return;
    const stale = staleAcks(acks, autos, nowIso);
    if (stale.length) forget(stale);
  }, [ready, acks, autos, nowIso, forget]);

  function leave(id: string) {
    if (reducedMotion()) return;
    setLeaving((s) => new Set(s).add(id));
    clearTimeout(timers.current.get(id));
    timers.current.set(
      id,
      setTimeout(() => {
        setLeaving((s) => {
          const n = new Set(s);
          n.delete(id);
          return n;
        });
        timers.current.delete(id);
      }, LEAVE_MS),
    );
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (todos.add(draft)) setDraft("");
    inputRef.current?.focus();
  }

  return (
    <section className="dcard tb-todo" aria-labelledby={titleId}>
      <div className="dcard-head">
        <Icon name="check" size={15} className="dcard-ico" />
        <h2 id={titleId}>À faire</h2>
        {todos.ready ? <span className="dcount">{count}</span> : null}
        {todos.ready && todos.where === "local" ? (
          <span className="dcard-hint" title="La liste est gardée dans ce navigateur jusqu'à ce que la base la prenne en charge (migration 130).">
            sur cet appareil
          </span>
        ) : null}
      </div>

      <form className="todo-add" onSubmit={submit}>
        <input
          ref={inputRef}
          className="field-in"
          type="text"
          value={draft}
          maxLength={TODO_TEXT_MAX}
          placeholder="Ajouter une tâche…"
          aria-label="Nouvelle tâche"
          enterKeyHint="done"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setDraft("");
          }}
        />
        <button type="submit" className="btn btn-ghost btn-sm" disabled={draft.trim() === ""}>
          Ajouter
        </button>
      </form>

      <ul className="todo-list" aria-label="Tâches à faire" aria-busy={!todos.ready}>
        {shownAutos.map((t) => {
          const seen = !!todos.state.acks[t.key];
          const due = t.due ? remainingLabel(t.due, today) : null;
          return (
            <li key={t.key} className={`todo-row auto${seen ? " is-done" : ""}${leaving.has(t.key) ? " leaving" : ""}`}>
              <div className="todo-in">
                <Check
                  checked={seen}
                  label={`${t.text} — ${t.detail}`}
                  onChange={(on) => {
                    if (!on) return todos.unsee(t.key);
                    todos.see(t.key);
                    leave(t.key);
                    toast(`${t.text} : fait.`, { action: { label: "Annuler", onClick: () => todos.unsee(t.key) } });
                  }}
                />
                {/* Une tâche sur une offre est un lien vers sa fiche (Cmd + clic : sa page dans un nouvel onglet). */}
                {"opportunityId" in t.open ? (
                  <OfferLink bare id={t.open.opportunityId} className="todo-body" onOpen={() => onOpen(t)}>
                    <span className="todo-text">{t.text}</span>
                    <span className="todo-detail">{t.detail}</span>
                  </OfferLink>
                ) : (
                  <button type="button" className="todo-body" onClick={() => onOpen(t)}>
                    <span className="todo-text">{t.text}</span>
                    <span className="todo-detail">{t.detail}</span>
                  </button>
                )}
                <span className="todo-auto" title="Ajoutée par Kairo : elle disparaît d'elle-même quand c'est fait.">
                  <Icon name="zap" size={12} />
                  <span className="sr-only">Tâche ajoutée par Kairo</span>
                </span>
                {due ? <span className={`todo-due ${due.tone}`}>{due.text}</span> : null}
              </div>
            </li>
          );
        })}
        {shownOpen.map((i) => (
          <li key={i.id} className={`todo-row${i.doneAt ? " is-done" : ""}${leaving.has(i.id) ? " leaving" : ""}`}>
            <div className="todo-in">
              <Check
                checked={!!i.doneAt}
                label={i.text}
                onChange={(on) => {
                  todos.setDone(i.id, on);
                  if (on) leave(i.id);
                }}
              />
              <span className="todo-body is-static">
                <span className="todo-text">{i.text}</span>
              </span>
              <RemoveButton text={i.text} onRemove={() => removeWithUndo(todos, i.id)} />
            </div>
          </li>
        ))}
        {todos.ready && shownAutos.length === 0 && shownOpen.length === 0 ? (
          <li className="todo-empty">Rien en attente. Écris ce que tu dois faire, Kairo ajoute les relances et les dossiers prêts.</li>
        ) : null}
      </ul>

      {doneShown.length > 0 ? (
        <details className="todo-done">
          <summary>
            Terminées <span className="dcount">{doneShown.length}</span>
          </summary>
          <ul className="todo-list">
            {doneShown.map((i) => (
              <li key={i.id} className="todo-row is-done">
                <div className="todo-in">
                  <Check checked label={i.text} onChange={(on) => todos.setDone(i.id, on)} />
                  <span className="todo-body is-static">
                    <span className="todo-text">{i.text}</span>
                  </span>
                  <RemoveButton text={i.text} onRemove={() => removeWithUndo(todos, i.id)} />
                </div>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

function removeWithUndo(todos: Todos, id: string) {
  const item = todos.remove(id);
  if (item) toast("Tâche supprimée.", { action: { label: "Annuler", onClick: () => todos.restore(item) } });
}

/** La case : un vrai <input type="checkbox"> (clavier, lecteurs d'écran), dessiné à côté ; la coche se trace. */
export function Check({ checked, label, onChange }: { checked: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <span className="todo-check">
      <input type="checkbox" checked={checked} aria-label={checked ? `Rouvrir : ${label}` : `Fait : ${label}`} onChange={(e) => onChange(e.currentTarget.checked)} />
      <span className="todo-box" aria-hidden="true">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 6 9 17l-5-5" pathLength={1} />
        </svg>
      </span>
    </span>
  );
}

function RemoveButton({ text, onRemove }: { text: string; onRemove: () => void }) {
  return (
    <button type="button" className="todo-x" aria-label={`Supprimer : ${text}`} title="Supprimer" onClick={onRemove}>
      <Icon name="x" size={13} strokeWidth={2} />
    </button>
  );
}
