"use client";

/**
 * Leviers (26/10/2026, brief de Cowork) : ce que la personne fait, en dehors de ses candidatures,
 * pour renforcer son dossier — compétitions, projets de recherche, préparation des tests en ligne,
 * projets perso, certifications ou cours. Groupés par état (en cours, pas commencés, faits,
 * abandonnés), rangés par prochaine échéance ; chaque champ s'édite en place, au double-clic. La
 * prochaine échéance d'un levier ouvert passe dans Échéances et Aujourd'hui (même source).
 * Quelques leviers connus s'ajoutent en un clic (liste curée, `lib/leviers/suggestions.ts`).
 */
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { agendaToday } from "@/components/agenda/use-agenda";
import { Icon } from "@/components/ui/icons";
import { levierChoices } from "@/lib/leviers/choices";
import { GROUP_LABEL, KIND_LABEL, LEVIER_KINDS, TITLE_MAX, groupLeviers, newDraft, type Levier, type LevierKind, type LevierStatus } from "@/lib/leviers/levier";
import { draftFromSuggestion, openSuggestions, type LevierSuggestion } from "@/lib/leviers/suggestions";
import { useAppState, useAppStore } from "@/lib/store";
import { LeviersTabs } from "./leviers-tabs";
import { LevierRow } from "./levier-row";
import { Fold } from "@/components/ui/fold";

/** Les groupes repliés à l'arrivée : ce qui est terminé ne prend pas la place de ce qui avance. */
const FOLDED_AT_START: readonly LevierStatus[] = ["done", "dropped"];

export function LeviersPage({ focusId }: { focusId: string | null }) {
  const store = useAppStore();
  const state = useAppState();
  const leviers = state.leviers;
  const available = leviers !== null;
  const list = useMemo(() => leviers ?? [], [leviers]);
  const today = agendaToday();
  const hintId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const choices = useMemo(
    () => levierChoices({ applications: state.applications, opportunities: state.opportunities, interviews: state.interviewTraces, targets: state.companyTargets }),
    [state.applications, state.opportunities, state.interviewTraces, state.companyTargets],
  );
  const groups = useMemo(() => groupLeviers(list), [list]);
  const suggestions = useMemo(() => openSuggestions(list), [list]);
  const count = (s: LevierStatus) => list.filter((l) => l.status === s).length;

  // Un levier visé par son adresse (`?levier=`) : déplié, son groupe ouvert, amené à l'écran.
  const target = focusId && list.some((l) => l.id === focusId) ? focusId : null;
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(target ? [target] : []));
  const [folded, setFolded] = useState<Set<LevierStatus>>(() => {
    const targetStatus = list.find((l) => l.id === target)?.status;
    return new Set(FOLDED_AT_START.filter((s) => s !== targetStatus));
  });
  const [arrived, setArrived] = useState<string | null>(target);
  useEffect(() => {
    if (!target) return;
    const row = document.getElementById(`levier-${target}`);
    row?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    document.getElementById(`lv-toggle-${target}`)?.focus({ preventScroll: true });
    const t = setTimeout(() => setArrived(null), 1600);
    return () => clearTimeout(t);
  }, [target]);

  const toggle = (id: string) =>
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleGroup = (s: LevierStatus) =>
    setFolded((cur) => {
      const next = new Set(cur);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });

  /** Après l'ajout : le levier déplié, son groupe ouvert, le focus sur lui. */
  function reveal(l: Levier) {
    setExpanded((cur) => new Set(cur).add(l.id));
    setFolded((cur) => {
      const next = new Set(cur);
      next.delete(l.status);
      return next;
    });
    requestAnimationFrame(() => document.getElementById(`lv-toggle-${l.id}`)?.focus());
  }

  function remove(l: Levier) {
    // Le focus va à la rangée suivante du groupe, sinon à la précédente, sinon au titre de la page.
    const group = groups.find((g) => g.status === l.status)?.items ?? [];
    const at = group.findIndex((x) => x.id === l.id);
    const neighbour = group[at + 1] ?? group[at - 1] ?? null;
    const removed = store.removeLevier(l.id);
    if (!removed) return;
    toast.success(`« ${removed.title} » supprimé.`, {
      action: { label: "Annuler", onClick: () => store.restoreLevier(removed) },
    });
    requestAnimationFrame(() => (neighbour ? document.getElementById(`lv-toggle-${neighbour.id}`) : headingRef.current)?.focus());
  }

  const [adding, setAdding] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);

  return (
    <div className="scroll">
      <main className="inbox lv-page">
        <LeviersTabs current="leviers" />
        <div className="inbox-head lv-head">
          <div>
            <h1 ref={headingRef} tabIndex={-1}>
              Leviers
            </h1>
            {list.length ? (
              <p className="page-sum">
                <b>{count("doing")} en cours</b>
                <span className="sep">·</span>
                {count("todo")} pas commencé{count("todo") > 1 ? "s" : ""}
              </p>
            ) : null}
          </div>
          <button
            ref={addRef}
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setAdding(true)}
            disabled={!available || adding}
            title={available ? undefined : "Pas encore disponible"}
          >
            <Icon name="plus" size={13} strokeWidth={2.2} />
            Ajouter un levier
          </button>
        </div>

        <p id={hintId} className="sr-only">
          Double-clic, Entrée ou F2 pour modifier.
        </p>

        {!available ? (
          <p className="ech-notice" role="status">
            Les leviers arrivent bientôt : compétitions, recherche, préparation des tests et projets, à côté de tes candidatures.
          </p>
        ) : null}

        {adding ? (
          <Composer
            onCancel={() => {
              setAdding(false);
              requestAnimationFrame(() => addRef.current?.focus());
            }}
            onAdd={(kind, title) => {
              const l = store.addLevier(newDraft(kind, title));
              setAdding(false);
              if (l) reveal(l);
            }}
          />
        ) : null}

        {available && list.length === 0 ? (
          <div className="panel empty lv-empty">
            <b>Aucun levier pour l&apos;instant.</b>
            <p>
              Note ici ce qui renforce ton dossier en dehors des candidatures : une compétition, un projet de recherche, la préparation d&apos;un test en
              ligne, un projet perso. Leurs échéances arrivent dans Échéances et Aujourd&apos;hui.
            </p>
          </div>
        ) : null}

        {list.length ? (
          <p className="lv-help" aria-hidden="true">
            Double-clic sur un champ pour le modifier.
          </p>
        ) : null}

        {groups.map((g) => {
          const foldable = FOLDED_AT_START.includes(g.status);
          const open = !folded.has(g.status);
          const headId = `lv-group-${g.status}`;
          return (
            <section key={g.status} className={`lv-group lv-${g.status}`} aria-labelledby={headId}>
              <h2 id={headId}>
                {foldable ? (
                  <button type="button" className="lv-fold" aria-expanded={open} aria-controls={`${headId}-rows`} onClick={() => toggleGroup(g.status)}>
                    <Icon name="chevron" size={13} strokeWidth={2} />
                    {GROUP_LABEL[g.status]}
                  </button>
                ) : (
                  GROUP_LABEL[g.status]
                )}
                <span className="dcount">{g.items.length}</span>
              </h2>
              <Fold open={open}>
                <ul id={`${headId}-rows`} className="lv-rows">
                  {g.items.map((l) => (
                    <LevierRow
                      key={l.id}
                      levier={l}
                      choices={choices}
                      opportunities={state.opportunities}
                      today={today}
                      hintId={hintId}
                      expanded={expanded.has(l.id)}
                      highlight={arrived === l.id}
                      onToggle={() => toggle(l.id)}
                      onSave={(patch) => store.updateLevier(l.id, patch)}
                      onRemove={() => remove(l)}
                    />
                  ))}
                </ul>
              </Fold>
            </section>
          );
        })}

        {available && suggestions.length ? (
          <Suggestions
            items={suggestions}
            startOpen={list.length === 0}
            onAdd={(s) => {
              const l = store.addLevier(draftFromSuggestion(s));
              if (l) {
                toast.success(`« ${l.title} » ajouté à tes leviers.`);
                reveal(l);
              }
            }}
          />
        ) : null}
      </main>
    </div>
  );
}

function Composer({ onAdd, onCancel }: { onAdd: (kind: LevierKind, title: string) => void; onCancel: () => void }) {
  const [kind, setKind] = useState<LevierKind>("competition");
  const [title, setTitle] = useState("");
  const [error, setError] = useState(false);
  const errorId = useId();
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError(true);
    onAdd(kind, title.trim());
  }
  return (
    <form
      className="lv-compose"
      aria-label="Nouveau levier"
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
    >
      <select className="field-in lv-in" aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value as LevierKind)}>
        {LEVIER_KINDS.map((k) => (
          <option key={k} value={k}>
            {KIND_LABEL[k]}
          </option>
        ))}
      </select>
      <input
        className="field-in lv-in"
        autoFocus
        aria-label="Titre"
        placeholder="Titre, ex. IMC Prosperity"
        maxLength={TITLE_MAX}
        value={title}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(e) => {
          setTitle(e.target.value);
          setError(false);
        }}
      />
      <button type="submit" className="btn btn-primary btn-sm">
        Ajouter
      </button>
      <button type="button" className="btn btn-subtle btn-sm" onClick={onCancel}>
        Annuler
      </button>
      {error ? (
        <p id={errorId} className="lv-err" role="alert">
          Donne un titre au levier.
        </p>
      ) : null}
    </form>
  );
}

function Suggestions({ items, startOpen, onAdd }: { items: LevierSuggestion[]; startOpen: boolean; onAdd: (s: LevierSuggestion) => void }) {
  const [open, setOpen] = useState(startOpen);
  const headId = useId();
  return (
    <section className="lv-group lv-sugg" aria-labelledby={headId}>
      <h2 id={headId}>
        <button type="button" className="lv-fold" aria-expanded={open} aria-controls={`${headId}-rows`} onClick={() => setOpen((v) => !v)}>
          <Icon name="chevron" size={13} strokeWidth={2} />
          À ajouter en un clic
        </button>
        <span className="dcount">{items.length}</span>
      </h2>
      <Fold open={open}>
        <ul id={`${headId}-rows`} className="lv-rows">
          {items.map((s) => (
            <li key={s.key} className="lv-sugg-row">
              <div className="lv-sugg-main">
                <b>{s.title}</b>
                <span className="lv-meta">
                  {KIND_LABEL[s.kind]}
                  <span className="sep" aria-hidden="true">
                    ·
                  </span>
                  {s.about}
                </span>
              </div>
              <div className="lv-sugg-side">
                <a className="btn btn-subtle btn-sm" href={s.url} target="_blank" rel="noreferrer" aria-label={`Page officielle : ${s.title}`}>
                  Page officielle
                  <Icon name="arrow" size={12} />
                </a>
                <button type="button" className="btn btn-ghost btn-sm" aria-label={`Ajouter ${s.title} à mes leviers`} onClick={() => onAdd(s)}>
                  <Icon name="plus" size={13} strokeWidth={2.2} />
                  Ajouter
                </button>
              </div>
            </li>
          ))}
        </ul>
      </Fold>
    </section>
  );
}
