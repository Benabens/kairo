"use client";

import type { CSSProperties } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { openOnKey, ScoreBadge, Tile, TitleLink } from "@/components/ui/atoms";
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
  daysSince,
  daysUntil,
  formatCount,
  formatDateShort,
  formatRelative,
  referenceNowMs,
} from "@/lib/format";
import { runScan } from "@/lib/scan";
import { useSpace } from "@/lib/space";
import { selectInboxCount, selectIsNew, selectLastRun, useAppState, useAppStore } from "@/lib/store";
import type { Opportunity } from "@/lib/types";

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

// Décalage d'entrée, plafonné pour que les longues listes ne traînent pas.
function delay(i: number): CSSProperties {
  return { animationDelay: `calc(${Math.min(i, 8)} * var(--t-stagger))` };
}

export function Today() {
  const state = useAppState();
  const store = useAppStore();
  const { space } = useSpace();
  const spaceLabel = SPACES.find((s) => s.id === space)?.label ?? space;
  const opportunities = Object.values(state.opportunities);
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

  const relancesAll = Object.values(state.applications)
    .filter((a) => a.status === "applied" || a.status === "followed_up")
    .map((a) => {
      const o = state.opportunities[a.opportunityId];
      const stale = daysSince(a.lastContactAt ?? a.appliedAt ?? o.scrapedAt);
      const overdue = a.nextActionDate ? -daysUntil(a.nextActionDate) : null;
      return { o, a, stale, overdue: overdue !== null && overdue > 0 ? overdue : null };
    })
    .filter((x) => x.stale > 7 || x.overdue !== null)
    .sort((a, b) => b.stale - a.stale);
  const relances = relancesAll.slice(0, 4);

  // À trier = les signaux pertinents sans candidature, TOUS espaces (même
  // règle que l'Inbox par défaut) ; on affiche les 4 meilleurs. La sidebar,
  // elle, compte le même ensemble restreint à l'espace courant : on donne les
  // deux pour que l'écart (13 414 vs 6 919) se lise comme un périmètre, pas
  // comme une incohérence.
  const signauxAll = opportunities
    .filter((o) => !state.applications[o.id] && isRelevant(o.score))
    .sort(compareByScore);
  const signaux = signauxAll.slice(0, 4);
  const signauxFresh = signauxAll.filter((o) => selectIsNew(state, o)).length;
  const inboxCount = selectInboxCount(state, space);

  // Compteur du pied de page : le vrai total de la table (compté en base au
  // chargement) — le store ne porte que les offres pertinentes et les cartes
  // suivies, pas les écartées ni les non scorées.
  const totalCount = state.totalOpportunities;
  const sourceCount = new Set(opportunities.map((o) => o.source)).size;
  const todayLabel = cap(DATE_HEADER.format(new Date(referenceNowMs())));

  return (
    <div className="scroll">
      <main className="today">
        <div className="today-head">
          <p className="today-date">{todayLabel} · les 3 espaces</p>
          <h1>Aujourd&apos;hui</h1>
          <p className="today-lede">
            <b>{formatCount(deadlinesAll.length)} échéances</b> à venir, <b>{formatCount(relancesAll.length)} relances</b> à faire,{" "}
            <b>{formatCount(signauxAll.length)} signaux</b> à trier sur les 3 espaces, dont {formatCount(inboxCount)} dans {spaceLabel} — {formatCount(signauxFresh)} nouveaux depuis le scan de {scanTime}.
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
                    Aucune date limite ni événement dans les 12 prochains jours — rien ne presse.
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
                      className="ag-row ag-row-scored list-in"
                      style={delay(i)}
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
                <h2 id="rl-title">Relances</h2>
                <span className="block-count">{relancesAll.length}</span>
                <span className="block-note">candidatures sans réponse</span>
              </div>
              <div className="agenda">
                {relances.length === 0 && (
                  <p className="block-empty">
                    Aucune relance à faire — tes candidatures sont à jour.
                  </p>
                )}
                {relances.map(({ o, stale, overdue }, i) => (
                  <div
                    className="ag-row list-in"
                    style={{ gridTemplateColumns: "var(--tile) minmax(0,1fr) auto auto", ...delay(i) }}
                    key={o.id}
                    tabIndex={0}
                    onClick={() => store.openDrawer(o.id)}
                    onKeyDown={openOnKey(() => store.openDrawer(o.id))}
                  >
                    <Tile company={o.company} />
                    <div className="ag-body">
                      <div className="ag-title"><TitleLink url={o.url}>{o.title}</TitleLink></div>
                      <div className="ag-meta">
                        {o.company}<span className="sep">·</span>
                        {overdue !== null ? `relance dépassée de ${overdue} j` : "aucune relance planifiée"}
                      </div>
                    </div>
                    <button
                      className="ag-act"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        store.followUp(o.id);
                        toast(`Relance notée pour ${o.company} · passé en Relancé`);
                      }}
                    >
                      Relancer
                    </button>
                    <div className="ag-when warn">
                      <b>{stale} j</b>
                      <span className="sub">sans action</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="block" aria-labelledby="sig-title">
              <div className="block-head">
                <h2 id="sig-title">À trier</h2>
                <span className="block-count">{formatCount(signauxAll.length)}</span>
                <span className="block-note">3 espaces · {formatCount(inboxCount)} dans {spaceLabel}</span>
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
                    className="ag-row list-in"
                    style={{ "--lead": "var(--tile-sm)", ...delay(i) } as CSSProperties}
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

        {/* Scanner — ligne calme pleine largeur */}
        <div className="scanline">
          <span className="live"><span className="scan-dot" />Scraper</span>
          <span className="dim">
            dernier scan <span className="mono">{scanTime}</span> · {sourceCount} sources · {formatCount(totalCount)} opportunités
            {lastRun ? ` · ${formatRelative(lastRun.startedAt)}` : ""}
          </span>
          <span className="grow" />
          <button className="btn btn-ghost btn-sm" onClick={() => runScan(store)} disabled={state.scanning}>
            {state.scanning ? "Scan en cours…" : "Scanner maintenant"}
          </button>
        </div>
      </main>
    </div>
  );
}
