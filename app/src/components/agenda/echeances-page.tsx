"use client";

/**
 * Échéances (20/10/2026, demande de Ben) : tout ce que la personne doit faire, ou à quoi elle
 * doit être, et quand — entretiens, tests en ligne, relances qu'elle a programmées, ses leviers,
 * rappels du Réseau, rappels de préparation ; lus surtout dans ses e-mails, ou ajoutés par elle.
 * Décisions de Ben du 28/10 : pas les dates limites des offres (l'Inbox les filtre) ; une échéance
 * passée sort de la liste, sans « en retard » ni rouge (« Voir les passées », replié). Jour par
 * jour (agenda) ou à la suite (liste) ;
 * « Coller un bilan » les met à jour d'un coup (rien n'est écrit sans validation) ; « Copier pour
 * un agent IA » et « Exporter (.ics) » les sortent de Kairo. Même source qu'Aujourd'hui.
 */
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Icon, type IconName } from "@/components/ui/icons";
import { Switch } from "@/components/ui/switch";
import { Check } from "@/components/ui/check";
import { OfferLink } from "@/components/ui/offer-link";
import { bucketsOf, longDay, pastOf, shortWhen, toIcs, toMarkdown, upcomingOf, type AgendaEntry } from "@/lib/agenda/agenda";
import type { Echeance, EcheanceKind } from "@/lib/agenda/echeance";
import { addDays } from "@/lib/dashboard";
import { formatDateShort } from "@/lib/format";
import { levierHref } from "@/lib/leviers/levier";
import { useNetworkStore } from "@/lib/reseau/store";
import { useAppStore } from "@/lib/store";
import { EcheanceForm } from "./echeance-form";
import { PasteDialog } from "./paste-dialog";
import { ACCOUNT_TIME_ZONE, useAgendaEntries } from "./use-agenda";

const KIND_ICON: Record<EcheanceKind, IconName> = { interview: "users", test: "note", candidature: "flag", relance: "bell", autre: "today" };
const ORIGIN_ICON: Partial<Record<AgendaEntry["origin"], IconName>> = { levier: "rise", prepa: "level" };

/** Ce que le moment court tait : pourquoi « à faire », pourquoi « ~ ». */
function whenTitle(x: AgendaEntry): string | undefined {
  if (x.planned) return "Le jour que tu as prévu ; la date limite est dans la ligne.";
  if (x.precision === "approx") return x.time ? "Heure approximative" : "Date approximative";
  return undefined;
}

function metaParts(x: AgendaEntry): string[] {
  const due =
    x.planned && x.dueDay
      ? `date limite ${formatDateShort(`${x.dueDay}T12:00:00Z`)}${x.time ? ` ${x.precision === "approx" ? "~" : ""}${x.time}` : ""}`
      : null;
  return [x.label, x.company, x.durationMin ? `${x.durationMin} min` : null, x.platform, x.language, due, x.settled].filter((p): p is string => !!p);
}

export function EcheancesPage() {
  const store = useAppStore();
  const router = useRouter();
  const netStore = useNetworkStore();
  const [view, setView] = useState<"agenda" | "liste">("agenda");
  const [showDone, setShowDone] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [editing, setEditing] = useState<Echeance | "new" | null>(null);

  const { available, entries, today } = useAgendaEntries();
  const open = upcomingOf(entries, today);
  const past = pastOf(entries, today);
  const undated = open.filter((x) => !x.day).length;
  const done = entries.filter((x) => x.done);

  const openEntry = (x: AgendaEntry) => {
    if (x.echeance && available) return setEditing(x.echeance);
    if (x.open?.type === "offer") return store.openDrawer(x.open.id);
    if (x.open?.type === "contact") return netStore.openContact(x.open.id);
    if (x.open?.type === "levier") return router.push(levierHref(x.open.id));
    if (x.open?.type === "page") return router.push(x.open.href);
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
    const blob = new Blob([toIcs(entries, stamp, today)], { type: "text/calendar;charset=utf-8" });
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
            Les échéances arrivent bientôt. En attendant, tu vois ici les entretiens et tests datés de tes candidatures.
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

        {open.length === 0 ? (
          <div className="panel empty ech-empty">
            <b>Aucune échéance à venir.</b>
            <p>
              Colle ton bilan de la semaine, ou ajoute un entretien : Kairo les range jour par jour. Les tests et entretiens lus dans tes e-mails arrivent ici seuls.
            </p>
          </div>
        ) : view === "agenda" ? (
          <AgendaView entries={open} today={today} onOpen={openEntry} onToggle={toggle} />
        ) : (
          <ListView entries={open} onOpen={openEntry} onToggle={toggle} />
        )}

        {past.length ? (
          <details className="ech-past">
            <summary>
              <Icon name="chevronRight" size={13} strokeWidth={2} className="ech-past-chev" />
              Voir les passées <span className="dcount">{past.length}</span>
            </summary>
            <div className="ech-rows">
              {past.map((x) => (
                <Row key={x.id} x={x} dated onOpen={openEntry} onToggle={toggle} />
              ))}
            </div>
          </details>
        ) : null}

        {showDone && done.length ? (
          <section className="ech-group ech-done" aria-labelledby="ech-done">
            <h2 id="ech-done">
              Faites <span className="dcount">{done.length}</span>
            </h2>
            <div className="ech-rows">
              {done.map((x) => (
                <Row key={x.id} x={x} dated onOpen={openEntry} onToggle={toggle} />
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
        const byDay = b.key === "semaine" || b.key === "plus_tard";
        const days = byDay ? [...new Set(b.entries.map((x) => x.day!))] : [null];
        return (
          <section key={b.key} className={`ech-group ech-${b.key}`} aria-labelledby={`ech-${b.key}`}>
            <h2 id={`ech-${b.key}`}>
              {b.label}
              {b.key === "aujourdhui" || b.key === "demain" ? <span className="ech-date">{longDay(b.key === "aujourdhui" ? today : addDays(today, 1))}</span> : null}
              <span className="dcount">{b.entries.length}</span>
            </h2>
            {days.map((day) => (
              <div key={day ?? "all"} className="ech-day" role={day ? "group" : undefined} aria-label={day ? longDay(day) : undefined}>
                {day ? <p className="ech-dayhead" aria-hidden="true">{cap(longDay(day))}</p> : null}
                <div className="ech-rows">
                  {b.entries
                    .filter((x) => !day || x.day === day)
                    .map((x) => (
                      <Row key={x.id} x={x} onOpen={onOpen} onToggle={onToggle} />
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

function ListView({ entries, onOpen, onToggle }: { entries: AgendaEntry[]; onOpen: (x: AgendaEntry) => void; onToggle: (x: AgendaEntry, on: boolean) => void }) {
  return (
    <section className="ech-group" aria-label="Toutes les échéances">
      <div className="ech-rows">
        {entries.map((x) => (
          <Row key={x.id} x={x} dated onOpen={onOpen} onToggle={onToggle} />
        ))}
      </div>
    </section>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Le corps d'une ligne : la page d'un levier ou d'un plan de préparation, sinon un bouton qui ouvre l'échéance (formulaire) ou le contact. */
function MainTarget({ x, onOpen, children }: { x: AgendaEntry; onOpen: (x: AgendaEntry) => void; children: ReactNode }) {
  if (x.open?.type === "levier" || x.open?.type === "page") {
    return (
      <Link className="ech-main" href={x.open.type === "page" ? x.open.href : levierHref(x.open.id)}>
        {children}
      </Link>
    );
  }
  return (
    <button type="button" className="ech-main" onClick={() => onOpen(x)}>
      {children}
    </button>
  );
}

function Row({ x, dated = false, onOpen, onToggle }: { x: AgendaEntry; dated?: boolean; onOpen: (x: AgendaEntry) => void; onToggle: (x: AgendaEntry, on: boolean) => void }) {
  const source =
    x.origin === "reseau"
      ? "Rappel du Réseau"
      : x.origin === "levier"
        ? "Levier"
        : x.origin === "prepa"
          ? "Plan de préparation"
          : x.echeance?.source === "email"
            ? "Lue dans un e-mail"
            : null;
  return (
    <div className={`ech-row k-${x.kind}${x.done ? " done" : ""}`}>
      {x.echeance && x.origin === "echeance" ? (
        <Check checked={x.done} label={x.title} onChange={(on) => onToggle(x, on)} />
      ) : (
        <span className="ech-kind" title={source ?? undefined} aria-hidden="true">
          <Icon name={ORIGIN_ICON[x.origin] ?? KIND_ICON[x.kind]} size={13} strokeWidth={2} />
        </span>
      )}
      <span className="ech-when" title={whenTitle(x)}>
        {dated ? <span className="ech-day-short">{x.day ? formatDateShort(`${x.day}T12:00:00Z`) : "sans date"}</span> : null}
        <b>{shortWhen(x)}</b>
      </span>
      <MainTarget x={x} onOpen={onOpen}>
        <span className="ech-title">{x.title}</span>
        <span className="ech-meta">
          {metaParts(x).map((p, i) => (
            <span key={i}>
              {i ? <span className="sep" aria-hidden="true">·</span> : null}
              {p}
            </span>
          ))}
        </span>
        {x.note ? <span className="ech-note">{x.note}</span> : null}
      </MainTarget>
      <span className="ech-side">
        {source ? <span className="ech-src">{source}</span> : null}
        {x.origin === "echeance" && x.open?.type === "offer" ? (
          <OfferLink bare id={x.open.id} url={null} className="btn btn-subtle btn-sm" label={`Fiche de la candidature : ${x.company ?? x.title}`}>
            Fiche
          </OfferLink>
        ) : null}
        {x.link ? (
          <a className="iconbtn" href={x.link} target="_blank" rel="noreferrer" aria-label={`Ouvrir le lien : ${x.title}`} title="Ouvrir le lien">
            <Icon name="arrow" size={14} />
          </a>
        ) : null}
      </span>
    </div>
  );
}
