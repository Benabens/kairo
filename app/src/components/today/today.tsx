"use client";

import type { CSSProperties } from "react";
import Link from "next/link";
import { openOnKey, ScoreBadge, Tile, TitleLink, useEntrance } from "@/components/ui/atoms";
import { TodayNetwork } from "@/components/reseau/today-network";
import {
  APPLICATION_STATUS_LABELS,
  compareByScore,
  isProvisionalScore,
  isRelevant,
  KANBAN_ARCHIVED_STATUSES,
  KIND_TAG_LABELS,
  SPACES,
} from "@/lib/constants";
import {
  daysUntil,
  formatCount,
  formatDateShort,
  referenceNowMs,
} from "@/lib/format";
import { useSpace } from "@/lib/space";
import { selectIsNew, selectLastRun, useAppState, useAppStore } from "@/lib/store";
import { STEP_LABELS, URGENCY_LABEL, URGENCY_ORDER, currentStepOf, fmtDay, nextActionFor, type NextAction } from "@/lib/timeline";
import type { Application, Opportunity } from "@/lib/types";

/** Entrée du bloc Échéances — la sémantique n'est jamais confondue. */
interface Echeance {
  o: Opportunity;
  /** Jours restants (≥ 0). */
  du: number;
  /** Date limite de candidature, début d'événement, ou événement en cours (fin). */
  what: "candidature" | "debut" | "en_cours";
}

const WHAT_LABEL: Record<Echeance["what"], string> = {
  candidature: "date limite de candidature",
  debut: "début de l'événement",
  en_cours: "en cours — se termine",
};

function whenDate(e: Echeance): string {
  if (e.what === "candidature") return e.o.deadline!;
  if (e.what === "debut") return e.o.startsAt!;
  return e.o.endsAt ?? e.o.startsAt!;
}

const DATE_HEADER = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Paris",
});
const TIME_FMT = new Intl.DateTimeFormat("fr-FR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Paris",
});

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Décalage d'entrée, plafonné pour que les longues listes ne traînent pas ;
// rien après la fenêtre d'entrée (les listes ne se ré-animent pas).
function delay(i: number, entering: boolean): CSSProperties | undefined {
  return entering ? { animationDelay: `calc(${Math.min(i, 8)} * var(--t-stagger))` } : undefined;
}

/** Accord français simple : « 1 action », « 2 actions », « 1 signal », « 8 552 signaux ». */
function plural(n: number, one: string, many = `${one}s`): string {
  return n > 1 ? many : one;
}

export function Today() {
  const state = useAppState();
  const store = useAppStore();
  const { space } = useSpace();
  const entering = useEntrance();
  const rowClass = entering ? " list-in" : "";
  const spaceLabel = SPACES.find((s) => s.id === space)?.label ?? space;
  // Aujourd'hui suit l'espace du sélecteur (Stages par défaut, choix mémorisé) :
  // échéances, signaux à trier et compteurs du chapeau portent sur cet espace.
  // Les relances, elles, concernent toutes les candidatures.
  const opportunities = Object.values(state.opportunities).filter((o) => o.space === space);
  const lastRun = selectLastRun(state);
  const scanTime = lastRun ? TIME_FMT.format(new Date(lastRun.startedAt)) : "—";

  // Deux sémantiques distinctes, jamais déduites l'une de l'autre :
  // - `deadline`  : date limite de CANDIDATURE / inscription (CFP, clôture…) ;
  // - `startsAt`/`endsAt` : fenêtre d'un ÉVÉNEMENT (hackathon, conf, soumissions).
  // Une offre avec une deadline dans les 12 j remonte comme « candidature » ;
  // sinon un événement qui débute dans les 12 j (« début ») ou déjà commencé
  // et pas terminé (« en cours »). Sans aucune date : rien — jamais inventé.
  // Les compteurs portent sur la liste complète ; on n'affiche que les plus
  // proches.
  const deadlinesAll: Echeance[] = opportunities
    .filter((o) => {
      const app = state.applications[o.id];
      // Une candidature morte (refusée/ghostée/ignorée) ne remonte plus. Hors
      // pipeline, seules les offres pertinentes (score > 0, comme l'Inbox par
      // défaut) méritent l'alerte — ni les écartées, ni les non-scorées.
      return app ? !KANBAN_ARCHIVED_STATUSES.includes(app.status) : isRelevant(o.score);
    })
    .flatMap((o): Echeance[] => {
      if (o.deadline) {
        const du = daysUntil(o.deadline);
        if (du >= 0 && du <= 12) return [{ o, du, what: "candidature" }];
      }
      if (o.startsAt) {
        const start = daysUntil(o.startsAt);
        const end = o.endsAt ? daysUntil(o.endsAt) : start;
        if (start >= 0 && start <= 12) return [{ o, du: start, what: "debut" }];
        if (start < 0 && end >= 0) return [{ o, du: end, what: "en_cours" }];
      }
      return [];
    })
    // Les dates limites de CANDIDATURE d'abord (c'est là qu'on peut rater
    // quelque chose), puis les événements ; à égalité, la plus proche, puis le score.
    .sort(
      (a, b) =>
        Number(a.what !== "candidature") - Number(b.what !== "candidature") ||
        a.du - b.du ||
        compareByScore(a.o, b.o),
    );
  const deadlines = deadlinesAll.slice(0, 8);
  const candidatureCount = deadlinesAll.filter((e) => e.what === "candidature").length;

  // « Ce qui t'attend » : la prochaine action de CHAQUE candidature (préparation,
  // relance J+10, OA, entretien, offre…), triée par urgence — en retard, aujourd'hui,
  // cette semaine. Les relances en font partie (même logique J+10, lib/timeline.ts).
  const todayIso = new Date(referenceNowMs()).toISOString().slice(0, 10);
  const relancesAll = Object.values(state.applications)
    .map((a) => {
      const o = state.opportunities[a.opportunityId];
      if (!o) return null;
      const next = nextActionFor(a, state.events[a.id] ?? [], todayIso);
      return next ? { o, a, next } : null;
    })
    .filter((x): x is { o: Opportunity; a: Application; next: NextAction } => x !== null)
    .sort((x, y) => URGENCY_ORDER[x.next.urgency] - URGENCY_ORDER[y.next.urgency] || (x.next.dueAt ?? "9").localeCompare(y.next.dueAt ?? "9"));
  const relances = relancesAll.slice(0, 6);
  const overdueCount = relancesAll.filter((x) => x.next.urgency === "overdue").length;

  // À trier = les signaux pertinents sans candidature de l'espace courant
  // (même règle et même effectif que l'Inbox et la sidebar) ; on affiche les
  // 4 meilleurs.
  const signauxAll = opportunities
    .filter((o) => !state.applications[o.id] && isRelevant(o.score))
    .sort(compareByScore);
  const signaux = signauxAll.slice(0, 4);
  const signauxFresh = signauxAll.filter((o) => selectIsNew(state, o)).length;

  const todayLabel = cap(DATE_HEADER.format(new Date(referenceNowMs())));

  return (
    <div className="scroll">
      <main className="today">
        <div className="today-head">
          <p className="today-date">{todayLabel} · {spaceLabel}</p>
          <h1>Aujourd&apos;hui</h1>
          <p className="today-lede">
            <b>{formatCount(deadlinesAll.length)} {plural(deadlinesAll.length, "échéance")}</b> à venir, <b>{formatCount(relancesAll.length)} {plural(relancesAll.length, "action")}</b> à mener{overdueCount ? ` (${overdueCount} en retard)` : ""},{" "}
            <b>{formatCount(signauxAll.length)} {plural(signauxAll.length, "signal", "signaux")}</b> à trier dans {spaceLabel} — {formatCount(signauxFresh)} {plural(signauxFresh, "nouveau", "nouveaux")} depuis le scan de {scanTime}.
          </p>
        </div>

        <div className="today-grid">
          {/* Colonne principale — Échéances */}
          <div className="today-main">
            <section className="block" aria-labelledby="dl-title">
              <div className="block-head">
                <h2 id="dl-title">Échéances</h2>
                <span className="block-count">{formatCount(deadlinesAll.length)}</span>
                <span className="block-note">
                  {candidatureCount > 0
                    ? `${formatCount(candidatureCount)} date${candidatureCount > 1 ? "s" : ""} limite${candidatureCount > 1 ? "s" : ""} de candidature · ${formatCount(deadlinesAll.length - candidatureCount)} événement${deadlinesAll.length - candidatureCount > 1 ? "s" : ""}`
                    : "wishlist ou non — rien ne passe inaperçu"}
                </span>
              </div>
              <div className="agenda">
                {deadlines.length === 0 && (
                  <p className="block-empty">
                    Aucune date limite ni événement dans les 12 prochains jours — rien ne presse.{" "}
                    <Link className="block-link" href="/inbox">
                      Trier l&apos;Inbox
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
                    </Link>
                  </p>
                )}
                {/* Clic sur le TITRE : l'annonce d'origine (vrai lien) ; clic
                    ailleurs dans la ligne : la fiche (score, raison, description,
                    Wishlist / Ignorer) — comme dans l'Inbox et le Pipeline. */}
                {deadlines.map((e, i) => {
                  const { o, du, what } = e;
                  const app = state.applications[o.id];
                  const stateLabel = app ? APPLICATION_STATUS_LABELS[app.status] : "À trier";
                  const tone = du <= 3 ? "danger" : du <= 7 ? "warn" : "";
                  const open = () => store.openDrawer(o.id);
                  return (
                    <div
                      className={`ag-row ag-row-scored${rowClass}`}
                      style={delay(i, entering)}
                      key={`${o.id}-${what}`}
                      tabIndex={0}
                      onClick={open}
                      onKeyDown={openOnKey(open)}
                    >
                      <Tile company={o.company} />
                      <div className="ag-body">
                        <div className="ag-title"><TitleLink url={o.url}>{o.title}</TitleLink></div>
                        <div className="ag-meta">
                          {o.company}<span className="sep">·</span>
                          <span className="full">{KIND_TAG_LABELS[o.kind]}</span>
                          <span className="sep full">·</span>
                          {stateLabel}
                          <span className="sep">·</span>
                          {WHAT_LABEL[what]}
                        </div>
                      </div>
                      <ScoreBadge score={o.score} provisional={isProvisionalScore(o)} />
                      <div className={`ag-when ${tone}`}>
                        <b>{du} j</b>
                        <span className="sub">{formatDateShort(whenDate(e))}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Colonne droite — Relances puis À trier */}
          <div className="today-side">
            <section className="block" aria-labelledby="rl-title">
              <div className="block-head">
                <h2 id="rl-title">Ce qui t&apos;attend</h2>
                <span className="block-count">{relancesAll.length}</span>
                <span className="block-note">prochaine action par candidature</span>
              </div>
              <div className="agenda">
                {relances.length === 0 && (
                  <p className="block-empty">
                    Rien à faire — tes candidatures sont à jour.{" "}
                    <Link className="block-link" href="/pipeline">
                      Voir le Pipeline
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
                    </Link>
                  </p>
                )}
                {relances.map(({ o, a, next }, i) => {
                  const tone = next.urgency === "overdue" ? "danger" : next.urgency === "today" ? "warn" : "";
                  const open = () => store.resume(o.id, next.resume === "dossier" || next.resume === "runner" ? next.resume : null);
                  return (
                    <div
                      className={`ag-row ag-row-act${rowClass}`}
                      style={delay(i, entering)}
                      key={a.id}
                      tabIndex={0}
                      onClick={open}
                      onKeyDown={openOnKey(open)}
                    >
                      <Tile company={o.company} />
                      <div className="ag-body">
                        <div className="ag-title"><TitleLink url={o.url}>{o.title}</TitleLink></div>
                        <div className="ag-meta">
                          {o.company}<span className="sep">·</span>
                          {STEP_LABELS[currentStepOf(a, state.events[a.id] ?? [])]}<span className="sep">·</span>
                          {next.label}
                        </div>
                      </div>
                      {next.resume === "link" && next.link ? (
                        <a className="ag-act" href={next.link} target="_blank" rel="noreferrer" onClick={(ev) => ev.stopPropagation()}>Ouvrir</a>
                      ) : (
                        <button
                          className="ag-act"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            open();
                          }}
                        >
                          Reprendre
                        </button>
                      )}
                      <div className={`ag-when ${tone}`}>
                        <b>{next.dueAt ? fmtDay(next.dueAt) : "—"}</b>
                        <span className="sub">{URGENCY_LABEL[next.urgency] || "sans date"}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Réseau : rappels des contacts + signaux bien notés où Ben a un contact (fusion Trame). */}
            <TodayNetwork rowClass={rowClass} delay={(i) => delay(i, entering)} />

            <section className="block" aria-labelledby="sig-title">
              <div className="block-head">
                <h2 id="sig-title">À trier</h2>
                <span className="block-count">{formatCount(signauxAll.length)}</span>
                <span className="block-note">{spaceLabel} · les mêmes que l&apos;Inbox</span>
                <Link className="block-link" href="/inbox">
                  Ouvrir l&apos;Inbox
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
                </Link>
              </div>
              <div className="agenda">
                {signaux.length === 0 && (
                  <p className="block-empty">
                    Rien de neuf à trier — l&apos;horizon est dégagé.
                  </p>
                )}
                {signaux.map((o, i) => (
                  <div
                    className={`ag-row ag-row-sm${rowClass}`}
                    style={delay(i, entering)}
                    key={o.id}
                    tabIndex={0}
                    onClick={() => store.openDrawer(o.id)}
                    onKeyDown={openOnKey(() => store.openDrawer(o.id))}
                  >
                    <Tile company={o.company} size={24} />
                    <div className="ag-body">
                      <div className="ag-title"><TitleLink url={o.url}>{o.title}</TitleLink></div>
                      <div className="ag-meta">{o.company}</div>
                    </div>
                    <ScoreBadge score={o.score} provisional={isProvisionalScore(o)} />
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
        {/* Un écran, une commande : « Scanner » vit dans la topbar (et ⌘K), plus de ligne de pied. */}
      </main>
    </div>
  );
}
