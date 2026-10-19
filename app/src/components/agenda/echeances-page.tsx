"use client";

/**
 * Échéances (20/10/2026, demande de Ben) : tout ce que la personne doit faire, ou à quoi elle
 * doit être, et quand — entretiens, tests en ligne, dates limites de candidature, relances
 * qu'elle a programmées, rappels du Réseau. Jour par jour (agenda) ou à la suite (liste) ;
 * « Coller un bilan » les met à jour d'un coup (rien n'est écrit sans validation) ; « Copier pour
 * un agent IA » et « Exporter (.ics) » les sortent de Kairo. Même source qu'Aujourd'hui.
 */
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Icon, type IconName } from "@/components/ui/icons";
import { Switch } from "@/components/ui/switch";
import { Check } from "@/components/today/todo-list";
import { bucketOf, bucketsOf, daysFrom, longDay, toIcs, toMarkdown, type AgendaEntry } from "@/lib/agenda/agenda";
import type { Echeance, EcheanceKind } from "@/lib/agenda/echeance";
import { shortDeadlines } from "@/lib/dashboard";
import { formatDateShort } from "@/lib/format";
import { useNetworkStore } from "@/lib/reseau/store";
import { useAppState, useAppStore } from "@/lib/store";
import { EcheanceForm } from "./echeance-form";
import { PasteDialog } from "./paste-dialog";
import { ACCOUNT_TIME_ZONE, agendaToday, useAgendaEntries } from "./use-agenda";

const KIND_ICON: Record<EcheanceKind, IconName> = { interview: "users", test: "note", candidature: "flag", relance: "bell", autre: "today" };
/** Une date limite du catalogue compte un an à l'avance ; au-delà, elle n'est pas une échéance. */
const CATALOGUE_HORIZON = 366;

/** Le moment d'une ligne, en colonne : l'heure, « avant 23:59 », « à faire », « ~ ». */
function rowWhen(x: AgendaEntry): { text: string; title?: string } {
  if (x.planned) return { text: "à faire", title: "Le jour que tu as prévu ; la date limite est dans la ligne." };
  if (!x.time) return x.precision === "approx" ? { text: "~", title: "Date approximative" } : { text: "" };
  const t = x.precision === "approx" ? `~${x.time}` : x.time;
  return { text: x.timing === "before" ? `avant ${t}` : t, title: x.precision === "approx" ? "Heure approximative" : undefined };
}

function metaParts(x: AgendaEntry): string[] {
  const due =
    x.planned && x.dueDay
      ? `date limite ${formatDateShort(`${x.dueDay}T12:00:00Z`)}${x.time ? ` ${x.precision === "approx" ? "~" : ""}${x.time}` : ""}`
      : null;
  return [x.label, x.company, x.durationMin ? `${x.durationMin} min` : null, x.platform, x.language, due].filter((p): p is string => !!p);
}

export function EcheancesPage() {
  const state = useAppState();
  const store = useAppStore();
  const netStore = useNetworkStore();
  const [view, setView] = useState<"agenda" | "liste">("agenda");
  const [showDone, setShowDone] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [editing, setEditing] = useState<Echeance | "new" | null>(null);

  // Les dates limites des candidatures suivies (Wishlist), un an devant : le catalogue les tient.
  const tracked = useMemo(() => Object.values(state.applications).map((a) => state.opportunities[a.opportunityId]).filter((o) => !!o), [state.applications, state.opportunities]);
  const { available, entries, today } = useAgendaEntries(useMemo(() => shortDeadlines(tracked, state.applications, agendaToday(), CATALOGUE_HORIZON), [tracked, state.applications]));
  const open = entries.filter((x) => !x.done);
  const late = open.filter((x) => bucketOf(x, today) === "retard").length;
  const undated = open.filter((x) => !x.day).length;
  const done = entries.filter((x) => x.done);

  const openEntry = (x: AgendaEntry) => {
    if (x.echeance && available) return setEditing(x.echeance);
    if (x.open?.type === "offer") return store.openDrawer(x.open.id);
    if (x.open?.type === "contact") return netStore.openContact(x.open.id);
  };
  const toggle = (x: AgendaEntry, on: boolean) => x.echeance && store.setEcheanceDone(x.echeance.id, on);

  async function copyForAgent() {
    const md = toMarkdown(entries, today, ACCOUNT_TIME_ZONE);
    try {
      await navigator.clipboard.writeText(md);
      toast.success(`Liste copiée (${open.length} échéance${open.length > 1 ? "s" : ""}) : colle-la à ton agent IA.`);
    } catch {
      toast.error("Copie refusée par le navigateur. Réessaie depuis cette page, onglet au premier plan.");
    }
  }
  function exportIcs() {
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const blob = new Blob([toIcs(entries, stamp)], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "kairo-echeances.ics";
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Fichier .ics prêt : ouvre-le avec ton calendrier.");
  }

  return (
    <div className="scroll">
      <main className="inbox ech-page">
        <div className="inbox-head ech-head">
          <div>
            <h1>Échéances</h1>
            <p className="page-sum">
              <b>{open.length} à venir</b>
              {late ? (
                <>
                  <span className="sep">·</span>
                  <span className="ech-late">{late} en retard</span>
                </>
              ) : null}
              {undated ? (
                <>
                  <span className="sep">·</span>
                  {undated} sans date
                </>
              ) : null}
            </p>
          </div>
          <div className="ech-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyForAgent()} disabled={open.length === 0}>
              <Icon name="note" size={13} />
              Copier pour un agent IA
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={exportIcs} disabled={open.length === 0}>
              <Icon name="today" size={13} />
              Exporter (.ics)
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing("new")} disabled={!available} title={available ? undefined : "Pas encore disponible"}>
              <Icon name="plus" size={13} strokeWidth={2.2} />
              Ajouter
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setPasting(true)} disabled={!available} title={available ? undefined : "Pas encore disponible"}>
              <Icon name="pen" size={13} />
              Coller un bilan
            </button>
          </div>
        </div>

        {!available ? (
          <p className="ech-notice" role="status">
            Les échéances arrivent bientôt. En attendant, tu vois ici les entretiens et tests datés de tes candidatures, et leurs dates limites.
          </p>
        ) : null}

        <div className="ech-bar">
          <div className="seg" role="group" aria-label="Vue">
            {(["agenda", "liste"] as const).map((v) => (
              <button key={v} type="button" className={view === v ? "on" : undefined} aria-pressed={view === v} onClick={() => setView(v)}>
                {v === "agenda" ? "Jour par jour" : "Liste"}
              </button>
            ))}
          </div>
          {done.length ? <Switch label={`Afficher les faites (${done.length})`} checked={showDone} onChange={(e) => setShowDone(e.currentTarget.checked)} /> : null}
        </div>

        {open.length === 0 && !(showDone && done.length) ? (
          <div className="panel empty ech-empty">
            <b>Aucune échéance à venir.</b>
            <p>
              Colle ton bilan de la semaine, ou ajoute un entretien : Kairo les range jour par jour, avec les dates limites de tes candidatures.
            </p>
          </div>
        ) : view === "agenda" ? (
          <AgendaView entries={open} today={today} onOpen={openEntry} onToggle={toggle} />
        ) : (
          <ListView entries={open} today={today} onOpen={openEntry} onToggle={toggle} />
        )}

        {showDone && done.length ? (
          <section className="ech-group ech-done" aria-labelledby="ech-done">
            <h2 id="ech-done">
              Faites <span className="dcount">{done.length}</span>
            </h2>
            <div className="ech-rows">
              {done.map((x) => (
                <Row key={x.id} x={x} today={today} dated onOpen={openEntry} onToggle={toggle} />
              ))}
            </div>
          </section>
        ) : null}
      </main>
      {pasting ? <PasteDialog onClose={() => setPasting(false)} today={today} /> : null}
      {editing ? <EcheanceForm initial={editing === "new" ? null : editing} today={today} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function AgendaView({ entries, today, onOpen, onToggle }: { entries: AgendaEntry[]; today: string; onOpen: (x: AgendaEntry) => void; onToggle: (x: AgendaEntry, on: boolean) => void }) {
  return (
    <>
      {bucketsOf(entries, today).map((b) => {
        const byDay = b.key === "semaine" || b.key === "plus_tard" || b.key === "retard";
        const days = byDay ? [...new Set(b.entries.map((x) => x.day!))] : [null];
        return (
          <section key={b.key} className={`ech-group ech-${b.key}`} aria-labelledby={`ech-${b.key}`}>
            <h2 id={`ech-${b.key}`}>
              {b.label}
              {b.key === "aujourdhui" || b.key === "demain" ? <span className="ech-date">{longDay(b.key === "aujourdhui" ? today : addDay(today))}</span> : null}
              <span className="dcount">{b.entries.length}</span>
            </h2>
            {days.map((day) => (
              <div key={day ?? "all"} className="ech-day" role={day ? "group" : undefined} aria-label={day ? longDay(day) : undefined}>
                {day ? <p className="ech-dayhead" aria-hidden="true">{cap(longDay(day))}</p> : null}
                <div className="ech-rows">
                  {b.entries
                    .filter((x) => !day || x.day === day)
                    .map((x) => (
                      <Row key={x.id} x={x} today={today} onOpen={onOpen} onToggle={onToggle} />
                    ))}
                </div>
              </div>
            ))}
          </section>
        );
      })}
    </>
  );
}

function ListView({ entries, today, onOpen, onToggle }: { entries: AgendaEntry[]; today: string; onOpen: (x: AgendaEntry) => void; onToggle: (x: AgendaEntry, on: boolean) => void }) {
  return (
    <section className="ech-group" aria-label="Toutes les échéances">
      <div className="ech-rows">
        {entries.map((x) => (
          <Row key={x.id} x={x} today={today} dated onOpen={onOpen} onToggle={onToggle} />
        ))}
      </div>
    </section>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const addDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

function Row({ x, today, dated = false, onOpen, onToggle }: { x: AgendaEntry; today: string; dated?: boolean; onOpen: (x: AgendaEntry) => void; onToggle: (x: AgendaEntry, on: boolean) => void }) {
  const when = rowWhen(x);
  const lateBy = x.day && !x.done ? -daysFrom(today, x.dueDay ?? x.day) : 0;
  const source = x.origin === "catalogue" ? "Date limite de l'annonce" : x.origin === "reseau" ? "Rappel du Réseau" : x.echeance?.source === "email" ? "Lue dans un e-mail" : null;
  return (
    <div className={`ech-row k-${x.kind}${x.done ? " done" : ""}`}>
      {x.echeance && x.origin === "echeance" ? (
        <Check checked={x.done} label={x.title} onChange={(on) => onToggle(x, on)} />
      ) : (
        <span className="ech-kind" title={source ?? undefined} aria-hidden="true">
          <Icon name={KIND_ICON[x.kind]} size={13} strokeWidth={2} />
        </span>
      )}
      <span className="ech-when" title={when.title}>
        {dated ? <span className="ech-day-short">{x.day ? formatDateShort(`${x.day}T12:00:00Z`) : "sans date"}</span> : null}
        <b>{when.text}</b>
      </span>
      <button type="button" className="ech-main" onClick={() => onOpen(x)}>
        <span className="ech-title">{x.title}</span>
        <span className="ech-meta">
          {metaParts(x).map((p, i) => (
            <span key={i}>
              {i ? <span className="sep" aria-hidden="true">·</span> : null}
              {p}
            </span>
          ))}
          {lateBy > 0 ? (
            <span className="ech-late">
              <span className="sep" aria-hidden="true">·</span>en retard de {lateBy} j
            </span>
          ) : null}
        </span>
        {x.note ? <span className="ech-note">{x.note}</span> : null}
      </button>
      <span className="ech-side">
        {source ? <span className="ech-src">{source}</span> : null}
        {x.link ? (
          <a className="iconbtn" href={x.link} target="_blank" rel="noreferrer" aria-label={`Ouvrir le lien : ${x.title}`} title="Ouvrir le lien">
            <Icon name="arrow" size={14} />
          </a>
        ) : null}
      </span>
    </div>
  );
}
