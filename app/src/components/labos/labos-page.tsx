"use client";

/**
 * Labos (chantier du 26/10/2026) — les programmes de recherche d'été (CONTEXT.md), lus sur
 * leur page officielle, avec l'éligibilité du compte : « Éligible », « À vérifier » ou « Non
 * éligible », chaque fois avec la phrase de la page dans la fiche. Rien n'est caché d'office :
 * un programme non éligible reste dans la liste, plus bas ; « Éligibles seulement » le retire.
 *
 * Une ligne = une offre du catalogue (`kind = research_program`) : un vrai lien vers sa fiche
 * (`OfferLink`), la date limite lue là où elle vit (`opportunity.deadline`), et sa place dans
 * le Pipeline quand le compte la suit — sa date limite est alors aussi dans Échéances.
 *
 * Second onglet, « Écrire à un labo » (`#ecrire`) : les responsables de labo ajoutés par la
 * personne (`LabContacts`).
 */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ScoreBadge } from "@/components/ui/atoms";
import { OfferLink } from "@/components/ui/offer-link";
import { Switch } from "@/components/ui/switch";
import { formatCount } from "@/lib/format";
import { agendaToday } from "@/components/agenda/use-agenda";
import {
  deadlineLine,
  eligibilityLine,
  FUNDING_LABEL,
  RESEARCH_VERDICT_LABEL,
  shownPrograms,
  studiesMissing,
  studiesWithHeadline,
  type ProgramSort,
  type ProgramView,
} from "@/lib/research";
import type { LabRead } from "@/lib/labs/db";
import { useAppState, useAppStore } from "@/lib/store";
import { LabContacts } from "./lab-contacts";

type Tab = "programmes" | "ecrire";

const SORTS: { id: ProgramSort; label: string }[] = [
  { id: "deadline", label: "Date limite" },
  { id: "score", label: "Note" },
];

function listJoin(items: string[]): string {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} et ${items[items.length - 1]}`;
}

export function LabosPage({ programs: read, labs }: { programs: ProgramView[] | null; labs: LabRead }) {
  const programs = useMemo(() => read ?? [], [read]);
  const [tab, setTab] = useState<Tab>("programmes");
  // L'onglet suit l'adresse (#ecrire) : un lien ou un rechargement y ramène.
  useEffect(() => {
    if (window.location.hash === "#ecrire") setTab("ecrire");
  }, []);
  function choose(next: Tab) {
    setTab(next);
    window.history.replaceState(null, "", next === "ecrire" ? "#ecrire" : window.location.pathname + window.location.search);
  }
  const state = useAppState();
  const store = useAppStore();
  const today = agendaToday();
  const [eligibleOnly, setEligibleOnly] = useState(false);
  const [sort, setSort] = useState<ProgramSort>("deadline");

  // Les lignes entrent dans le store : la fiche s'ouvre dessus, comme depuis l'Inbox.
  useEffect(() => {
    store.absorb(programs.map((p) => p.opportunity));
  }, [programs, store]);

  const byId = useMemo(() => new Map(programs.map((p) => [p.opportunity.id, p])), [programs]);
  const rows = useMemo(
    () =>
      shownPrograms(
        programs.map((p) => ({ id: p.opportunity.id, verdict: p.eligibility?.verdict ?? null, deadline: p.opportunity.deadline, score: p.opportunity.score })),
        { sort, eligibleOnly },
        today,
      ),
    [programs, sort, eligibleOnly, today],
  );
  const tracked = useMemo(() => new Set(Object.values(state.applications).map((a) => a.opportunityId)), [state.applications]);
  const eligible = programs.filter((p) => p.eligibility?.verdict === "ok").length;
  const studies = state.profile.studies ? studiesWithHeadline(state.profile.studies, state.profile.headline) : null;
  const missing = studies ? studiesMissing(studies) : [];

  return (
    <div className="lab-page">
      <div className="lab-head lab-head-top">
        <h1>Labos</h1>
        <div className="seg lab-tabs" role="tablist" aria-label="Labos">
          <button type="button" role="tab" id="lab-tab-programmes" aria-selected={tab === "programmes"} aria-controls="lab-panel" className={tab === "programmes" ? "on" : undefined} onClick={() => choose("programmes")}>
            Programmes d&apos;été
          </button>
          <button type="button" role="tab" id="lab-tab-ecrire" aria-selected={tab === "ecrire"} aria-controls="lab-panel" className={tab === "ecrire" ? "on" : undefined} onClick={() => choose("ecrire")}>
            Écrire à un labo
          </button>
        </div>
      </div>
      <div id="lab-panel" role="tabpanel" aria-labelledby={`lab-tab-${tab}`}>
        {tab === "ecrire" ? <LabContacts read={labs} /> : programsTab()}
      </div>
    </div>
  );

  function programsTab() {
    return (
      <>
      <div className="lab-head">
        <p className="page-sum">
          <b>
            {formatCount(programs.length)} programme{programs.length > 1 ? "s" : ""} d&apos;été en labo
          </b>
          <span className="sep">·</span>
          {formatCount(eligible)} où tu es éligible
          <span className="sep">·</span>
          lus sur leur page officielle, comparés à ton profil
        </p>
      </div>

      {missing.length > 0 ? (
        <p className="lab-note" role="note">
          Il manque {listJoin(missing)} : là où un programme en dépend, il reste « À vérifier ».{" "}
          <Link className="tlink-btn" href="/reglages#etudes">
            Compléter dans Réglages
          </Link>
        </p>
      ) : null}

      <div className="toolbar lab-toolbar">
        <Switch label="Éligibles seulement" checked={eligibleOnly} onChange={(e) => setEligibleOnly(e.target.checked)} className="ent-switch" />
        <div className="seg" role="group" aria-label="Trier les programmes">
          {SORTS.map((s) => (
            <button key={s.id} type="button" className={sort === s.id ? "on" : undefined} aria-pressed={sort === s.id} onClick={() => setSort(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="right">
          <span role="status">
            <b>{formatCount(rows.length)}</b> affiché{rows.length > 1 ? "s" : ""}
          </span>
        </div>
      </div>

      {read === null ? (
        <div className="panel ent-empty" role="alert">
          <p>
            <b>Les programmes n&apos;ont pas pu être lus.</b>
          </p>
          <p>Recharge la page dans un instant ; si cela persiste, la base est peut-être en maintenance.</p>
        </div>
      ) : programs.length === 0 ? (
        <div className="panel ent-empty">
          <p>
            <b>Aucun programme pour l&apos;instant.</b>
          </p>
          <p>Kairo lit les pages officielles chaque matin : les programmes arrivent après le prochain passage.</p>
        </div>
      ) : rows.length === 0 ? (
        <div className="panel ent-empty">
          <p>
            <b>Aucun programme où tu es éligible d&apos;après ton profil.</b>
          </p>
          <p>
            {missing.length > 0
              ? "Beaucoup restent « À vérifier » tant que tes études ne sont pas complètes."
              : "Les programmes « À vérifier » sont peut-être ouverts : la fiche dit ce qui reste à vérifier."}
          </p>
          <button type="button" className="tlink-btn" onClick={() => setEligibleOnly(false)}>
            Voir tous les programmes
          </button>
        </div>
      ) : (
        <ol className="panel lab-list">
          {rows.map((row) => {
            const p = byId.get(row.id);
            if (!p) return null;
            const o = p.opportunity;
            const verdict = p.eligibility?.verdict ?? null;
            const passed = !!o.deadline && o.deadline < today;
            return (
              <li key={o.id} className="lab-row">
                <div className="lab-main">
                  <OfferLink id={o.id} stretch className="lab-title">
                    {o.title}
                  </OfferLink>
                  <span className="lab-where">
                    {o.company}
                    {o.location ? <> · {o.location}</> : null}
                    {tracked.has(o.id) ? <span className="lab-tag">Au Pipeline</span> : null}
                  </span>
                </div>
                <span className={`lab-deadline${passed ? " is-past" : ""}${o.deadline ? "" : " is-unknown"}`}>
                  <span className="lab-k">Date limite</span>
                  {deadlineLine(o.deadline, p.facts, today)}
                </span>
                <span className="lab-funding">
                  <span className="lab-k">Financement</span>
                  {p.facts?.funding ? FUNDING_LABEL[p.facts.funding.value] : "Non dit"}
                </span>
                <span className="lab-elig">
                  {verdict ? (
                    <>
                      <span className={`elig-verdict is-${verdict}`}>{RESEARCH_VERDICT_LABEL[verdict]}</span>
                      <span className="lab-why">{eligibilityLine(p.eligibility)}</span>
                    </>
                  ) : (
                    <span className="lab-why">Éligibilité calculée après la lecture de sa page</span>
                  )}
                </span>
                <span className="lab-score">
                  <ScoreBadge score={o.score} />
                </span>
              </li>
            );
          })}
        </ol>
      )}
      </>
    );
  }
}
