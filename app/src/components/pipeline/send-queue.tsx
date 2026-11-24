"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import Link from "next/link";
import { PairExtension } from "@/components/copilot/pair-extension";
import { useAdaptedOffers } from "@/components/cv/use-adapted";
import { Tile } from "@/components/ui/atoms";
import { OfferLink } from "@/components/ui/offer-link";
import { openQueue, RULES_SEEDED_NOTE } from "@/lib/copilot-client";
import { formatDateShort } from "@/lib/format";
import { fetchCopilotQuota, fetchQueueFacts } from "@/lib/data-actions";
import { aiLine, aiPlan, heldRows, limitLine, queuePlan, queueRowNote, queueSummary, sendQueue, type AiQuota, type QueueFacts, type QueueRow } from "@/lib/send-queue";
import { SPACES } from "@/lib/constants";
import { selectHistoryIndex, selectTracked, useAppState, useAppStore } from "@/lib/store";
import { localToday } from "@/lib/company-process";
import type { OpportunityWithApplication } from "@/lib/types";
import { Fold } from "@/components/ui/fold";

/**
 * « À envoyer » (chantier 3) : la Wishlist que le copilote sait ouvrir, à enchaîner une par
 * une. Le bouton crée UN lot ; l'extension ouvre la première candidature, et la suivante vient
 * sur le geste de la personne dans le panneau du copilote. Rien n'est envoyé d'ici.
 */
export function SendQueue({ tracked }: { tracked: OpportunityWithApplication[] }) {
  const state = useAppState();
  const store = useAppStore();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pairOpen, setPairOpen] = useState(false);
  const bodyId = useId();
  const adapted = useAdaptedOffers();
  /** Le quota « candidatures aidées par l'IA » du mois ; null : pas (encore) lu — la file n'en dit rien. */
  const [quota, setQuota] = useState<AiQuota | null>(null);
  useEffect(() => {
    let live = true;
    void fetchCopilotQuota().then((q) => { if (live) setQuota(q); }, () => undefined);
    return () => { live = false; };
  }, []);
  /** Relevés du classement et plafonds d'employeur des offres de la file ; vide tant que rien n'est lu. */
  const [facts, setFacts] = useState<QueueFacts>({});
  // TOUTES les offres suivies du compte (autres espaces et archivées comprises) : le plafond de
  // candidatures d'un employeur se compte sur elles, comme le fait le serveur.
  const everything = SPACES.flatMap((s) => selectTracked(state, s.id));
  const factIds = everything.map((o) => o.id).sort().join(",");
  useEffect(() => {
    let live = true;
    if (factIds) void fetchQueueFacts(factIds.split(",")).then((f) => { if (live) setFacts(f); }, () => undefined);
    return () => { live = false; };
  }, [factIds]);
  /** Les offres de la file en cours : relues en base quand la personne revient sur Kairo. */
  const running = useRef<string[]>([]);

  useEffect(() => {
    // Elle revient de ses onglets de candidature : les cartes envoyées passent en « Candidaté ».
    const onVisible = (): void => {
      if (document.visibilityState !== "visible") return;
      for (const id of running.current) void store.syncApplication(id);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [store]);

  // Entreprises où la personne est déjà en process (126) : leurs lignes restent hors du lot.
  // Les annonces retirées connues dès le chargement (125) comptent avant que les faits arrivent.
  const known = Object.keys(state.offerExpiries).length
    ? Object.fromEntries([...new Set([...Object.keys(facts), ...Object.keys(state.offerExpiries)])].map((id) => [id, { ...facts[id], expired: facts[id]?.expired ?? state.offerExpiries[id] ?? null }]))
    : facts;
  // Une ligne qui dit l'historique de son entreprise ouvre la fiche sur lui.
  const openRow = (r: QueueRow): void => (r.tooEarly || r.double || r.past ? store.resume(r.id, "history") : store.openDrawer(r.id));
  // Historique par entreprise : trop tôt pour repostuler = hors du lot ; double candidature = dite, elle part.
  const rows = sendQueue(tracked, state.events, known, everything, state.companyProcesses, { index: selectHistoryIndex(state), today: localToday(), rules: state.postingRules });
  if (rows.length === 0) return null;
  const plan = queuePlan(rows);
  // Le plafond de candidatures d'un employeur : dit AVANT de partir, et ses lignes en trop restent hors du lot.
  const limitNote = limitLine(rows);
  const held = heldRows(rows);
  // Qui aura l'IA ce mois-ci, dit AVANT de partir : hors quota = règles seules, jamais de refus.
  const ai = aiPlan(rows, quota);
  const aiNote = quota ? aiLine(ai, quota.limit) : null;

  async function start(): Promise<void> {
    if (busy) return;
    setBusy(true);
    const result = await openQueue(plan.now);
    setBusy(false);
    if (result.ok) {
      running.current = rows.filter((r) => plan.now.includes(r.applicationId)).map((r) => r.id);
      toast(
        result.queued > 1
          ? `File ouverte : ${result.queued} candidatures, une à la fois. Relis, envoie toi-même, puis demande la suivante dans le panneau du copilote.`
          : "Formulaire ouvert dans le copilote. Relis, puis envoie toi-même.",
      );
      if (result.rulesSeeded) toast(RULES_SEEDED_NOTE);
      return;
    }
    // L'extension est là mais pas connectée à ce compte : le code est proposé ici même.
    if (result.signedOut) {
      setPairOpen(true);
      setOpen(true);
    }
    // Extension absente, muette ou trop ancienne : l'action mène là où ça se règle (fiche du store, guide de l'app).
    const help = result.help;
    toast(result.message, help ? { action: { label: help.label, onClick: () => window.open(help.url, "_blank", "noopener,noreferrer") } } : undefined);
  }

  return (
    <section className={`arch panel sendq${open ? " open" : ""}`} aria-label="À envoyer">
      <div className="sendq-head">
        <button type="button" className="arch-head" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={bodyId}>
          <svg className="chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
          À envoyer <span className="mono">{rows.length - held.length}</span>
        </button>
        <p className="sendq-sum">
          {queueSummary(rows)}
          {plan.later > 0 ? ` Les ${plan.now.length} premières maintenant, ${plan.later} ensuite.` : ""}
          {aiNote ? <span className="sendq-ai">{aiNote}</span> : null}
          {limitNote ? <span className="sendq-limit">{limitNote}</span> : null}
        </p>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void start()} disabled={busy || plan.now.length === 0}>
          {busy ? "Préparation…" : "Enchaîner avec le copilote"}
        </button>
      </div>
      <Fold open={open}>
        <div className="arch-body" id={bodyId}>
          {pairOpen ? (
            <div className="sendq-pair">
              <h3>Connecter l&apos;extension du copilote</h3>
              <PairExtension />
              <button type="button" className="tlink-btn" onClick={() => setPairOpen(false)}>Fermer</button>
            </div>
          ) : null}
          <ol className="sendq-list">
            {/* Ce qui part maintenant ; le reste se compte, il viendra au tour suivant. */}
            {ai.rows.map((r, i) => (
              <li key={r.id} className="sendq-cvrow">
                <OfferLink bare id={r.id} className="sendq-row" onOpen={() => openRow(r)} label={`${i + 1}. ${r.title}, ${r.company} — ${queueRowNote(r)}. Ouvrir la fiche.`}>
                  <span className="mono rank" aria-hidden="true">{i + 1}</span>
                  <Tile company={r.company} size={24} />
                  <span className="t">{r.title} — {r.company}</span>
                  <span className="note" data-coverage={r.coverage} data-ai={r.ai}>{queueRowNote(r)}</span>
                  <span className="mono">{r.deadline ? formatDateShort(r.deadline) : "—"}</span>
                  <span className="score" style={{ "--sc": "var(--st-wishlist)" } as CSSProperties}>{r.score ?? "—"}</span>
                </OfferLink>
                {/* Le CV adapté à cette offre part avec la candidature (Mon CV adapté). */}
                <Link className="btn btn-ghost btn-sm sendq-cv" href={`/cv/offre/${r.id}`} aria-label={`${adapted.has(r.id) ? "CV adapté" : "Adapter mon CV"} : ${r.title}, ${r.company}`}>
                  {adapted.has(r.id) ? "CV adapté" : "Adapter mon CV"}
                </Link>
              </li>
            ))}
          </ol>
          {plan.later > 0 ? <p className="sendq-more">Et {plan.later} autre{plan.later > 1 ? "s" : ""} ensuite, au prochain tour.</p> : null}
          {held.length > 0 ? (
            <ul className="sendq-list sendq-held" aria-label="Hors file : plafond de candidatures de l'employeur, entreprise où tu es déjà en process, ou trop tôt pour y repostuler">
              {held.map((r) => (
                <li key={r.id}>
                  <OfferLink bare id={r.id} className="sendq-row" onOpen={() => openRow(r)} label={`${r.title}, ${r.company} — ${queueRowNote(r)}. Ouvrir la fiche.`} title={r.limit && !r.inProcess ? `Une annonce de ${r.company.trim()} dit : « ${r.limit.quote} »` : undefined}>
                    <span className="mono rank" aria-hidden="true">—</span>
                    <Tile company={r.company} size={24} />
                    <span className="t">{r.title} — {r.company}</span>
                    <span className="note" data-coverage={r.coverage}>{queueRowNote(r)}</span>
                    <span className="mono">{r.deadline ? formatDateShort(r.deadline) : "—"}</span>
                    <span className="score" style={{ "--sc": "var(--st-wishlist)" } as CSSProperties}>{r.score ?? "—"}</span>
                  </OfferLink>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </Fold>
    </section>
  );
}
