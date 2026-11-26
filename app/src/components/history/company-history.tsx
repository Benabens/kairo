"use client";

/**
 * L'historique par entreprise à l'écran (idée de Ben, 16 et 20/10/2026) : la marque discrète des
 * listes (Inbox, Aujourd'hui), la ligne et le panneau de la fiche, et le formulaire du délai noté
 * par la personne. Les règles et les mots : `lib/company-history.ts`. Aucun effet sur la note.
 *
 * Le panneau ne dépend que d'un historique : la future page Entreprises le réutilise tel quel.
 */
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import {
  capLine,
  offerMark,
  postingRuleOf,
  pastDates,
  pastStatus,
  reapplyLine,
  ruleLine,
  standingOf,
  type OfferMark,
  type OfferPost,
  type OfferStanding,
} from "@/lib/company-history";
import { entreprisesHref } from "@/lib/company-book";
import { localToday, processDetail } from "@/lib/company-process";
import { removeCompanyApplyRule, saveCompanyApplyRule } from "@/lib/data-actions";
import { selectHistoryIndex, useAppState, useAppStore } from "@/lib/store";
import type { Opportunity } from "@/lib/types";
import { OfferLink } from "@/components/ui/offer-link";
import { Fold } from "@/components/ui/fold";
import { read } from "@/lib/read";

/** Ce qu'il faut d'une offre pour son historique : l'entreprise, et de quoi reconnaître le même poste. */
type MarkedOffer = Pick<Opportunity, "id" | "company"> & Partial<Pick<Opportunity, "title" | "kind">>;

/** L'intitulé et le type de l'offre — lus dans le store quand la ligne ne les porte pas (agenda). */
function postOf(opp: MarkedOffer, known: Opportunity | undefined): OfferPost | null {
  const title = opp.title ?? known?.title;
  return title ? { title, kind: opp.kind ?? known?.kind ?? null } : null;
}

/** L'historique de l'entreprise vu de cette offre (ses AUTRES candidatures), ou null. */
export function useOfferStanding(opp: MarkedOffer | null): OfferStanding | null {
  const state = useAppState();
  if (!opp) return null;
  return standingOf(opp.company, opp.id, selectHistoryIndex(state), state.postingRules[opp.id], postOf(opp, state.opportunities[opp.id]));
}

/** Pour une liste : la marque de chaque offre, l'historique calculé une fois pour toutes les lignes. */
export function useMarkOf(today: string = localToday()): (opp: MarkedOffer) => OfferMark | null {
  const state = useAppState();
  const index = selectHistoryIndex(state);
  return (opp) => {
    const standing = standingOf(opp.company, opp.id, index, state.postingRules[opp.id], postOf(opp, state.opportunities[opp.id]));
    return standing ? offerMark(standing, today) : null;
  };
}

/**
 * La marque, dans une ligne qui ouvre déjà la fiche : un bouton qui l'ouvre sur l'historique.
 * Le détail (survol, lecteur d'écran) dit les candidatures, le délai et d'où il vient.
 */
export function HistoryMark({ mark, opportunityId }: { mark: OfferMark; opportunityId: string }) {
  const store = useAppStore();
  // Un lien vers la fiche, ouverte sur l'historique (Cmd + clic : la page de l'offre).
  return (
    <OfferLink
      bare
      id={opportunityId}
      className={`hist-mark ${mark.tone}`}
      title={mark.detail}
      label={`${mark.text}. ${mark.detail} Ouvrir l'historique.`}
      onOpen={() => store.resume(opportunityId, "history")}
    >
      {mark.text}
    </OfferLink>
  );
}

/**
 * Fiche : la ligne sous l'entreprise (la marque, ou « N autres offres suivies »), qui déroule le
 * panneau. Ouverte d'office quand on arrive par la marque d'une liste.
 */
export function CompanyHistoryLine({ opp }: { opp: Opportunity }) {
  const state = useAppState();
  const store = useAppStore();
  const today = localToday();
  const standing = useOfferStanding(opp);
  const fromMark = state.resumeFocus === "history";
  const [open, setOpen] = useState(fromMark);
  const panelId = useId();

  // Ce que l'annonce de CETTE offre énonce (délai, règle de saison) : lu une fois.
  useEffect(() => {
    void store.loadPostingRule(opp.id);
  }, [opp.id, store]);
  useEffect(() => {
    setOpen(fromMark);
  }, [opp.id, fromMark]);

  // La candidature de cette offre, partie : son panneau (et « Noter un délai ») reste accessible même seule.
  const own = standing?.history.applications.find((p) => p.opportunityId === opp.id);
  if (!standing || (standing.others.length === 0 && !own?.sent)) return null;
  const mark = offerMark(standing, today);
  const others = standing.others.length;
  const label = mark
    ? mark.text
    : others > 0
      ? `${others} autre${others > 1 ? "s" : ""} offre${others > 1 ? "s" : ""} suivie${others > 1 ? "s" : ""} chez ${standing.name}`
      : `Historique chez ${standing.name}`;
  return (
    <>
      <div className="hist-line">
        <button type="button" className={`hist-mark ${mark?.tone ?? "past"}`} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((v) => !v)}>
          {label}
          <svg className="chev" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </button>
      </div>
      <Fold open={open}>
        <CompanyHistoryPanel id={panelId} standing={standing} currentId={opp.id} today={today} />
      </Fold>
    </>
  );
}

/** Le panneau : les candidatures de l'entreprise, où chacune s'est arrêtée, et quand retenter. */
export function CompanyHistoryPanel({ id, standing, currentId, today }: { id?: string; standing: OfferStanding; currentId: string | null; today: string }) {
  const state = useAppState();
  const { history } = standing;
  const headingId = useId();
  const when = reapplyLine(standing, today);
  // « En process » noté sur l'entreprise (126), par ses clés : son nom ou un alias explicite.
  const process = state.companyProcesses.find((p) => p.keys.some((k) => history.keys.includes(k))) ?? null;
  // Le plafond de candidatures de ses annonces (111) : lu à l'ouverture du panneau.
  const offerIds = [...history.applications.map((p) => p.opportunityId), ...(currentId ? [currentId] : [])].sort().join(",");
  const [caps, setCaps] = useState<{ for: string; caps: Record<string, { max: number; quote: string }> } | null>(null);
  useEffect(() => {
    let live = true;
    void read("apply-limits", offerIds.split(",")).then((found) => { if (live) setCaps({ for: offerIds, caps: found }); }, () => undefined);
    return () => { live = false; };
  }, [offerIds]);
  const cap = caps?.for === offerIds ? capLine(history, caps.caps) : null;
  return (
    <section id={id} className="m-sect hist-panel" aria-labelledby={headingId}>
      <div className="hist-panel-head">
        <h3 id={headingId}>Tes candidatures chez {standing.name}</h3>
        {/* La fiche se ferme d'elle-même quand l'écran change (`lib/offer-nav.tsx`) : la fermer ici
            ferait partir un retour arrière contre la navigation. */}
        <Link className="tlink-btn" href={entreprisesHref(standing.name)}>
          Voir dans Entreprises
        </Link>
      </div>
      <ol className="hist-list">
        {history.applications.map((p) => {
          const current = p.opportunityId === currentId;
          const dates = pastDates(p);
          return (
            <li key={p.applicationId} className={`hist-row${p.outcome === "rejected" ? " refused" : ""}${p.active ? " active" : ""}`}>
              <div className="hist-head">
                {current ? (
                  <span className="hist-title">{p.title}<span className="dim"> · cette offre</span></span>
                ) : (
                  <OfferLink bare id={p.opportunityId} className="hist-title tlink-btn">{p.title}</OfferLink>
                )}
                <span className="hist-status">{pastStatus(p)}</span>
              </div>
              {dates ? <p className="hist-dates">{dates}</p> : null}
              {p.refusalNote ? <p className="hist-note">Raison notée : {p.refusalNote}</p> : null}
              {p.notes ? <p className="hist-note dim">Notes : {p.notes.length > 160 ? `${p.notes.slice(0, 159)}…` : p.notes}</p> : null}
            </li>
          );
        })}
      </ol>
      <div className="hist-delay">
        {process ? <p className="hist-rule">En process {processDetail(process)}.</p> : null}
        {cap ? <p className="hist-rule">{cap}</p> : null}
        {when ? <p className="hist-when">{when}</p> : null}
        <ReapplyRuleEditor standing={standing} currentId={currentId} />
        <DeclaredRuleEditor company={standing.name} />
      </div>
    </section>
  );
}

function DeclaredRuleEditor({ company }: { company: string }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"interdit" | "limite_atteinte" | "attendre_jusqu_au">("limite_atteinte");
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const kindId = useId();
  const dateId = useId();
  const noteId = useId();
  async function save(): Promise<void> {
    setBusy(true);
    const result = await saveCompanyApplyRule(company, kind, kind === "attendre_jusqu_au" ? date : null, note || null);
    setBusy(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(`${company} · règle personnelle enregistrée.`);
    window.location.reload();
  }
  async function remove(): Promise<void> {
    setBusy(true);
    const result = await removeCompanyApplyRule(company);
    setBusy(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast(`${company} · règle personnelle retirée.`);
    window.location.reload();
  }
  if (!open) return <button type="button" className="tlink-btn" onClick={() => setOpen(true)}>Marquer une règle personnelle</button>;
  return (
    <form className="hist-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="hist-fields">
        <label htmlFor={kindId}>Règle pour {company}</label>
        <select id={kindId} className="field-in" value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
          <option value="interdit">Entreprise interdite</option>
          <option value="limite_atteinte">Limite atteinte</option>
          <option value="attendre_jusqu_au">Attendre jusqu’au</option>
        </select>
        {kind === "attendre_jusqu_au" ? <><label htmlFor={dateId}>Date</label><input id={dateId} className="field-in" type="date" required value={date} onChange={(event) => setDate(event.target.value)} /></> : null}
        <label htmlFor={noteId}>Note <span className="dim">(facultatif)</span></label>
        <input id={noteId} className="field-in" maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
      </div>
      <p className="hist-help">Source : moi. Le drapeau est immédiat dans l’Inbox et peut être retiré.</p>
      <div className="process-acts">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>Enregistrer</button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setOpen(false)}>Annuler</button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void remove()}>Retirer la règle</button>
      </div>
    </form>
  );
}

/** Le délai entre deux candidatures : d'où il vient, et celui que la personne note (il passe devant). */
function ReapplyRuleEditor({ standing, currentId }: { standing: OfferStanding; currentId: string | null }) {
  const store = useAppStore();
  const state = useAppState();
  const { history, rule } = standing;
  const mine = history.personRule;
  const [editing, setEditing] = useState(false);
  const [months, setMonths] = useState(String(mine?.months ?? 6));
  const [note, setNote] = useState(mine?.note ?? "");
  const [busy, setBusy] = useState(false);
  const monthsId = useId();
  const noteId = useId();
  // Ce que dit une annonce, quand la personne a noté son propre délai : on voit ce qu'il remplace.
  const overridden = mine ? postingRuleOf(history, currentId ? state.postingRules[currentId] : null) : null;

  async function save(): Promise<void> {
    const n = Number(months);
    if (!Number.isInteger(n) || n < 0 || n > 36) {
      toast.error("Le délai se note en mois, de 0 à 36.");
      return;
    }
    setBusy(true);
    const error = await store.saveCompanyReapply(mine?.company ?? history.name, n, note.trim() || null);
    setBusy(false);
    if (error) {
      toast.error(error);
      return;
    }
    setEditing(false);
    toast.success(n === 0 ? `${history.name} · aucun délai entre deux candidatures, noté.` : `${history.name} · ${n} mois entre deux candidatures, noté.`);
  }

  async function remove(): Promise<void> {
    if (!mine || busy) return;
    setBusy(true);
    const error = await store.removeCompanyReapply(mine.id);
    setBusy(false);
    if (error) toast.error(error);
    else toast(`${history.name} · délai retiré`);
  }

  if (editing) {
    return (
      <form className="hist-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="hist-fields">
          <label htmlFor={monthsId}>Délai entre deux candidatures</label>
          <span className="hist-months">
            <input id={monthsId} className="field-in" type="number" inputMode="numeric" min={0} max={36} step={1} value={months} onChange={(e) => setMonths(e.target.value)} required />
            <span>mois</span>
          </span>
          <label htmlFor={noteId}>Note <span className="dim">(facultatif)</span></label>
          <input id={noteId} className="field-in" type="text" maxLength={300} placeholder="Ex. : dit par la recruteuse" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <p className="hist-help">0 : l&apos;entreprise n&apos;impose aucun délai. Le tien passe devant celui des annonces.</p>
        <div className="process-acts">
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>Enregistrer</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)} disabled={busy}>Annuler</button>
        </div>
      </form>
    );
  }
  return (
    <>
      <p className="hist-rule">{rule ? ruleLine(rule) : "Aucun délai connu entre deux candidatures : ni dans une annonce, ni noté par toi."}</p>
      {overridden ? <p className="hist-rule dim">Une annonce dit : « {overridden.quote} »</p> : null}
      <div className="hist-acts">
        <button type="button" className="tlink-btn" onClick={() => { setMonths(String(mine?.months ?? 6)); setNote(mine?.note ?? ""); setEditing(true); }}>
          {mine ? "Modifier mon délai" : "Noter un délai"}
        </button>
        {mine ? <button type="button" className="tlink-btn" onClick={() => void remove()} disabled={busy}>Retirer mon délai</button> : null}
      </div>
    </>
  );
}
