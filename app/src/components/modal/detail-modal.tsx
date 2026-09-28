"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { ApplyDossier } from "./apply-dossier";
import { TimelineSection } from "./timeline-section";
import { TrameNetwork } from "./trame-network";
import {
  APPLICATION_STATUS_LABELS,
  isProvisionalScore,
  KANBAN_COLUMNS,
  KIND_LABELS,
  SPACES,
  scoreColorVar,
  scoreReasonText,
  sourceLabel,
} from "@/lib/constants";
import {
  daysSince,
  deadlineInfo,
  formatDateShort,
  formatRelative,
  formatSalary,
} from "@/lib/format";
import {
  selectOpportunity,
  useAppState,
  useAppStore,
} from "@/lib/store";
import type {
  ActivityType,
  ApplicationStatus,
  OpportunityWithApplication,
  Space,
} from "@/lib/types";

const SPACE_LABEL = Object.fromEntries(
  SPACES.map((s) => [s.id, s.label]),
) as Record<Space, string>;

const ACTIVITY_TITLE: Record<ActivityType, string> = {
  email_sent: "Email envoyé",
  reply: "Réponse reçue",
  status_change: "Statut modifié",
  note: "Note",
};

const HORIZON_GLYPH = (
  <svg className="glyph" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <line x1="4" y1="16.5" x2="20" y2="16.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <circle cx="12" cy="9" r="3.2" fill="currentColor" />
  </svg>
);
const CALENDAR_GLYPH = (
  <svg className="glyph" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M8 3v4m8-4v4M3 11h18" />
  </svg>
);

function ago(iso: string | null): string {
  if (!iso) return "—";
  const d = daysSince(iso);
  return d <= 0 ? "auj." : `${d} j`;
}

export function DetailModal() {
  const store = useAppStore();
  const state = useAppState();
  const id = state.drawerId;
  const open = id !== null;

  const live = id ? selectOpportunity(state, id) : null;
  const shownRef = useRef<OpportunityWithApplication | null>(null);
  if (live) shownRef.current = live;
  const opp = live ?? shownRef.current;

  const [notes, setNotes] = useState("");
  useEffect(() => {
    if (open && opp) setNotes(opp.application?.notes ?? "");
  }, [open, opp?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Texte de l'annonce : absent du snapshot initial (trop lourd), chargé à
  // l'ouverture de la fiche et mis en cache par le store. Une carte suivie
  // n'affiche pas la section : inutile d'aller le lire.
  const [descriptionFailed, setDescriptionFailed] = useState(false);
  const descriptionId =
    open && opp && !opp.application && opp.description === null ? opp.id : null;
  useEffect(() => {
    if (!descriptionId) return;
    let cancelled = false;
    setDescriptionFailed(false);
    store.loadDescription(descriptionId).then((ok) => {
      if (!cancelled && !ok) setDescriptionFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [descriptionId, store]);

  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    // La ligne (ou carte) qui a ouvert la fiche : le focus y revient à la
    // fermeture, si elle existe encore — sinon on ne le rend à personne.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const shell = document.querySelector<HTMLElement>(".app");
    if (shell) shell.inert = true;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") store.closeDrawer();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      // Une fiche contact ou la Capture (Réseau) peut avoir pris le relais : le shell reste inerte.
      if (shell && !document.querySelector(".modal-wrap.open")) shell.inert = false;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, store]);

  if (!opp) {
    return (
      <>
        <div className="scrim" />
        <div className="modal-wrap" />
      </>
    );
  }

  const app = opp.application;
  const tracked = app !== null;
  const sc = scoreColorVar(opp.score);
  // Score de REPLI (heuristique titre + société) : dit en clair, jamais
  // présenté comme une évaluation de l'annonce.
  const provisional = isProvisionalScore(opp);
  const reason = scoreReasonText(opp.scoreReason);
  const dl = opp.deadline ? deadlineInfo(opp.deadline) : null;
  const salary = formatSalary(opp.salaryMin, opp.salaryMax, opp.currency);
  const activities = app ? state.activities[app.id] ?? [] : [];

  const colIdx = app ? KANBAN_COLUMNS.findIndex((c) => c.statuses.includes(app.status)) : -1;
  const nextCol = colIdx >= 0 ? KANBAN_COLUMNS[colIdx + 1] : undefined;
  const statusLabel = app ? APPLICATION_STATUS_LABELS[app.status] : "";
  const statusColor = colIdx >= 0 ? KANBAN_COLUMNS[colIdx].colorVar : "var(--st-archived)";

  function close() {
    store.closeDrawer();
  }


  function like() {
    if (!opp) return;
    const oppId = opp.id;
    const company = opp.company;
    close();
    store.follow(oppId);
    toast(`${company} ajouté à la Wishlist`, {
      action: { label: "Annuler", onClick: () => store.restoreToInbox(oppId, "saved") },
    });
  }
  function skip() {
    if (!opp) return;
    const oppId = opp.id;
    close();
    store.ignore(oppId);
    toast("Signal ignoré", {
      action: { label: "Annuler", onClick: () => store.restoreToInbox(oppId, "ignored") },
    });
  }
  function advance() {
    if (!opp || !app) return;
    if (nextCol) {
      store.setStatus(opp.id, nextCol.status);
      toast(`${opp.company} · passé en ${nextCol.label}`);
    } else {
      toast("Candidature marquée acceptée — bravo");
    }
    close();
  }
  function archive() {
    if (!opp || !app) return;
    const oppId = opp.id;
    const prev: ApplicationStatus = app.status;
    store.setStatus(oppId, "rejected");
    close();
    toast(`${opp.company} archivé`, {
      action: { label: "Annuler", onClick: () => store.setStatus(oppId, prev) },
    });
  }
  function updateNotes(value: string) {
    setNotes(value);
    if (opp && tracked) store.saveNotes(opp.id, value);
  }

  return (
    <>
      <div className={`scrim${open ? " open" : ""}`} onClick={close} />
      <div className={`modal-wrap${open ? " open" : ""}`} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
        <div className="modal" role="dialog" aria-modal="true" aria-label="Fiche de l'offre">
          <div className="modal-head">
            {/* Référence courte (8 hex) : l'UUID complet n'aide personne à l'écran, il reste en title. */}
            <span className="ref mono" title={opp.id}>{opp.id.slice(0, 8)}</span>
            <span className="crumb">
              <span className="slash">/</span>
              <span className="co">{opp.company}</span>
              <span className="slash">/</span>
              {SPACE_LABEL[opp.space]}
            </span>
            <div className="grow" />
            <a className="btn btn-ghost btn-sm" href={opp.url} target="_blank" rel="noreferrer">
              Annonce<span className="sr-only"> (nouvel onglet)</span>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8" /></svg>
            </a>
            <button className="iconbtn" ref={closeRef} onClick={close} aria-label="Fermer (Échap)">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6 6 18M6 6l12 12" /></svg>
            </button>
          </div>

          <div className="modal-body">
            <div className="m-main">
              <h2 className="m-title">{opp.title}</h2>

              {tracked ? (
                app?.nextAction ? (
                  <div className="reason">
                    {CALENDAR_GLYPH}
                    <div>
                      <span className="lab">Prochaine action</span>
                      {app.nextAction}
                      {app.nextActionDate ? ` — ${formatDateShort(app.nextActionDate)}` : ""}
                    </div>
                  </div>
                ) : null
              ) : (
                <div className="reason">
                  {HORIZON_GLYPH}
                  <div>
                    <span className="lab">{provisional ? "Pourquoi ce score · provisoire" : "Pourquoi ce score"}</span>
                    {reason}
                    {provisional ? (
                      <p className="prov-note">
                        Score de repli calculé sur le titre et l&apos;entreprise (IA indisponible au
                        scan) — pas une évaluation de l&apos;annonce. Renoté au prochain rattrapage.
                      </p>
                    ) : null}
                  </div>
                </div>
              )}

              <TrameNetwork opp={opp} />
              <ApplyDossier opp={opp} app={app} />

              {!tracked && (
                <div className="m-sect">
                  <h3>Description</h3>
                  {opp.description === null ? (
                    <p className="block-empty" role="status">
                      {descriptionFailed ? (
                        <>
                          Description indisponible.{" "}
                          <button type="button" className="tlink-btn" onClick={() => void store.loadDescription(opp.id)}>Réessayer</button>
                        </>
                      ) : (
                        "Chargement de la description…"
                      )}
                    </p>
                  ) : opp.description.trim() === "" ? (
                    <p className="block-empty">Pas de description dans l&apos;annonce.</p>
                  ) : (
                    opp.description
                      .split(/\n{2,}|\n/)
                      .filter(Boolean)
                      .map((p, i) => <p key={i}>{p}</p>)
                  )}
                </div>
              )}

              {tracked ? <TimelineSection opp={opp} app={app!} /> : null}
              <div className="m-sect">
                <h3>Activité</h3>
                <div className="timeline">
                  {tracked ? (
                    activities.length > 0 ? (
                      activities.map((a, i) => (
                        <div key={a.id} className={`tl-event${i === 0 ? " fresh" : ""}`}>
                          <b>{ACTIVITY_TITLE[a.type]}</b>
                          <time dateTime={a.createdAt}>{formatRelative(a.createdAt)}</time>
                          {a.content ? <p>{a.content}</p> : null}
                        </div>
                      ))
                    ) : (
                      <div className="tl-event fresh">
                        <b>{app!.status === "saved" ? "Ajouté à la Wishlist" : `Passé en ${statusLabel}`}</b>
                        <p>Suivi depuis le Pipeline. Les prochaines étapes s&apos;afficheront ici.</p>
                      </div>
                    )
                  ) : (
                    <>
                      <div className="tl-event fresh"><b>Fiche consultée</b><span className="tl-when">maintenant</span></div>
                      <div className="tl-event">
                        <b>
                          {opp.score === null
                            ? "En attente de notation"
                            : provisional
                              ? `Score provisoire ${opp.score} — repli heuristique`
                              : `Score ${opp.score} — raison générée`}
                        </b>
                        <p>
                          {provisional
                            ? "Titre et entreprise seulement : l'IA n'a pas lu l'annonce. Renoté au prochain rattrapage."
                            : "Note calculée par les règles puis l'IA, sur l'intitulé de ton profil (Réglages)."}
                        </p>
                      </div>
                      <div className="tl-event">
                        <b>Signal détecté</b>
                        <p>Scan quotidien — source {sourceLabel(opp.source)}.</p>
                      </div>
                    </>
                  )}
                </div>
              </div>

              <div className="m-sect">
                <h3>Notes</h3>
                {tracked ? (
                  <textarea
                    className="notes"
                    aria-label="Notes sur l'offre"
                    placeholder="Une note, un contact, un angle d'attaque…"
                    value={notes}
                    onChange={(e) => updateNotes(e.target.value)}
                  />
                ) : (
                  // Une note ne vit que sur une candidature : sur un signal, la saisie serait perdue.
                  <p className="block-empty">Les notes se gardent sur une candidature : ajoute l&apos;offre à la Wishlist pour en écrire une.</p>
                )}
              </div>
            </div>

            <aside className="m-meta">
              <div className="m-score" style={{ "--sc": sc } as CSSProperties}>
                <span className="big">
                  {opp.score ?? "—"}
                  <small> / 100</small>
                </span>
                {provisional ? (
                  <span
                    className="prov-tag"
                    title="Repli heuristique (titre et entreprise), pas encore évalué par l'IA"
                  >
                    provisoire
                  </span>
                ) : (
                  <span className="unit">score</span>
                )}
              </div>
              <div className="m-props">
                {tracked && (
                  <div className="m-prop">
                    <label>Statut</label>
                    <span className="val">
                      <span className="st-label">
                        <span className="st-dot" style={{ "--st": statusColor } as CSSProperties} />
                        {statusLabel}
                      </span>
                    </span>
                  </div>
                )}
                <div className="m-prop">
                  <label>{!opp.deadline && opp.startsAt ? "Événement" : "Échéance"}</label>
                  <span className={`val mono${dl && dl.urgent ? (dl.overdue ? " danger" : " warn") : ""}`} style={dl && dl.urgent ? { color: dl.overdue ? "var(--danger)" : "var(--warn)" } : undefined}>
                    {opp.deadline
                      ? `${formatDateShort(opp.deadline)} · ${dl!.label}`
                      : opp.startsAt
                        ? `${formatDateShort(opp.startsAt)}${opp.endsAt && opp.endsAt !== opp.startsAt ? ` → ${formatDateShort(opp.endsAt)}` : ""}`
                        : "Rolling"}
                  </span>
                </div>
                <div className="m-prop">
                  <label>Type</label>
                  <span className="val">{KIND_LABELS[opp.kind]}</span>
                </div>
                {!tracked && (
                  <div className="m-prop">
                    <label>Source</label>
                    <span className="val">{sourceLabel(opp.source)}</span>
                  </div>
                )}
                <div className="m-prop">
                  <label>Rémunération</label>
                  <span className="val mono">{salary ?? "—"}</span>
                </div>
                <div className="m-prop">
                  <label>Lieu</label>
                  <span className="val">{opp.remote ? `${opp.location} · Remote` : opp.location}</span>
                </div>
                {tracked ? (
                  <div className="m-prop">
                    <label>Dans l&apos;étape</label>
                    <span className="val mono">{ago(app!.lastContactAt ?? app!.appliedAt ?? opp.scrapedAt)}</span>
                  </div>
                ) : (
                  <div className="m-prop">
                    <label>Espace</label>
                    <span className="val">{SPACE_LABEL[opp.space]}</span>
                  </div>
                )}
              </div>

              <div className="m-actions">
                {tracked ? (
                  <>
                    <button className="btn btn-primary" onClick={advance}>
                      {nextCol ? (
                        <>
                          Passer en {nextCol.label}
                          <svg className="glyph" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
                        </>
                      ) : (
                        <>
                          Marquer acceptée
                          <svg className="glyph" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="m5 13 4 4L19 7" /></svg>
                        </>
                      )}
                    </button>
                    <button className="btn btn-ghost" onClick={archive}>Archiver</button>
                  </>
                ) : (
                  <>
                    <button className="btn btn-primary" onClick={like}>Ajouter à la Wishlist</button>
                    <button
                      className="btn btn-ghost"
                      onClick={() => {
                        const oppId = opp.id;
                        store.appliedElsewhere(oppId);
                        toast(`${opp.company} · candidature enregistrée (envoyée aujourd'hui)`);
                      }}
                    >
                      J&apos;ai postulé ailleurs
                    </button>
                    <button className="btn btn-ghost" onClick={skip}>Ignorer ce signal</button>
                  </>
                )}
              </div>
              <div className="m-hint">
                {tracked ? (
                  <><span className="kbd" aria-hidden="true">[</span> <span className="kbd" aria-hidden="true">]</span><span className="sr-only">crochets</span> déplacer · <span className="kbd">Échap</span> fermer</>
                ) : (
                  <><span className="kbd" aria-hidden="true">↵</span><span className="sr-only">Entrée</span> ouvrir · <span className="kbd">Échap</span> fermer</>
                )}
              </div>
            </aside>
          </div>
        </div>
      </div>
    </>
  );
}
