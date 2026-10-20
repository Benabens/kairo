"use client";

/**
 * Courrier (migrations 155-156) : le journal des messages de recruteurs lus par Kairo, et d'où
 * ils viennent — la boîte Gmail du propriétaire, lue depuis son Mac, ou l'adresse de suivi.
 * Un effet appliqué seul s'annule ici ; un message à vérifier s'applique (candidature, type
 * d'entretien) ou s'écarte. Le corps d'un message n'est jamais là : objet, domaine, citation.
 */
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { Icon } from "@/components/ui/icons";
import { Tile } from "@/components/ui/atoms";
import { formatDateTime, referenceNowMs } from "@/lib/format";
import { supabaseConfigured } from "@/lib/supabase";
import {
  FATE_BADGE,
  READING_LABEL,
  STEP_CHOICE_LABEL,
  canApply,
  canDismiss,
  canUndo,
  confirmCodeShown,
  effectText,
  filterJournal,
  forwardAddress,
  gmailFilter,
  journalCounts,
  sourceLine,
  statusLabel,
  stepChoices,
  whyText,
  type JournalTab,
  type MailRow,
} from "@/lib/mail";
import { applyMailAction, dismissMailAction, forgetMailAction, inboundAddressAction, undoMailAction, type MailScreen } from "@/lib/mail-actions";
import { useAppState, useAppStore } from "@/lib/store";
import type { Application, Opportunity } from "@/lib/types";

/** Le ton du badge : celui des badges d'état existants (« en process », « retirée »). */
const FATE_TONE: Record<MailRow["fate"], string> = { applied: "mail-ok", pending: "process", noted: "", dismissed: "retired", undone: "retired" };

const TABS: { id: JournalTab; label: string }[] = [
  { id: "pending", label: "À vérifier" },
  { id: "applied", label: "Appliqués" },
  { id: "all", label: "Tout" },
];

export function Courrier({ initial }: { initial: MailScreen }) {
  const state = useAppState();
  const [rows, setRows] = useState<MailRow[]>(initial.messages);
  const counts = journalCounts(rows);
  const [tab, setTab] = useState<JournalTab>(counts.pending > 0 ? "pending" : "all");
  const shown = filterJournal(rows, tab);
  // L'heure réelle ; en démonstration, celle des fixtures (sinon « il y a 99 j »).
  const nowIso = useMemo(() => new Date(supabaseConfigured ? Date.now() : referenceNowMs()).toISOString(), []);
  const gmail = initial.sources.find((s) => s.channel === "gmail") ?? null;
  const forward = initial.sources.find((s) => s.channel === "forward") ?? null;
  const journalId = useId();

  const replace = (row: MailRow) => setRows((list) => list.map((r) => (r.id === row.id ? row : r)));
  const remove = (id: string) => setRows((list) => list.filter((r) => r.id !== id));

  return (
    <div className="scroll">
      <main className="dash courrier">
        <header className="dash-head">
          <h1>Courrier</h1>
          <p className="dash-sub">Les e-mails de recruteurs lus par Kairo. Il garde l&apos;objet, le domaine de l&apos;expéditeur et la phrase citée, jamais le reste.</p>
        </header>

        {!initial.available ? (
          <section className="dcard">
            <p className="dempty">Le suivi des e-mails n&apos;est pas encore disponible.</p>
          </section>
        ) : (
          <div className="courrier-board">
            <section className="dcard mail-journal" aria-labelledby={journalId}>
              <div className="dcard-head">
                <Icon name="mail" size={15} className="dcard-ico" />
                <h2 id={journalId}>Journal du courrier</h2>
                <div className="seg" role="group" aria-label="Filtrer le journal">
                  {TABS.map((t) => (
                    <button key={t.id} type="button" className={tab === t.id ? "on" : undefined} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>
                      {t.label}
                      <i>{counts[t.id]}</i>
                    </button>
                  ))}
                </div>
              </div>
              <div className="agenda dlist">
                {shown.length === 0 ? <p className="dempty">{emptyText(tab, state.owner, initial)}</p> : null}
                {shown.map((row) => (
                  <MailLine key={row.id} row={row} onRow={replace} onGone={remove} />
                ))}
              </div>
            </section>

            <aside className="mail-side">
              {state.owner ? <GmailCard line={sourceLine(gmail, nowIso)} /> : null}
              {initial.forward.open && initial.inboundAvailable ? (
                <ForwardCard initial={initial} domain={initial.forward.domain} line={sourceLine(forward, nowIso)} nowIso={nowIso} />
              ) : !state.owner ? (
                <section className="dcard">
                  <p className="dempty">L&apos;adresse de suivi n&apos;est pas encore ouverte : bientôt, tu pourras faire suivre tes e-mails de recruteurs à Kairo.</p>
                </section>
              ) : null}
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}

function emptyText(tab: JournalTab, owner: boolean, screen: MailScreen): string {
  if (tab === "pending") return "Rien à vérifier. Les e-mails sûrs s'appliquent seuls : ils sont dans « Appliqués ».";
  if (tab === "applied") return "Aucun e-mail n'a encore changé une candidature.";
  if (owner && !screen.sources.some((s) => s.channel === "gmail")) return "Aucun e-mail lu : ta boîte Gmail n'est pas encore connectée.";
  if (owner) return "Aucun e-mail de recruteur lu pour l'instant. Kairo lit ta boîte toutes les 15 minutes.";
  return "Aucun e-mail reçu. Fais suivre les e-mails de recruteurs à ton adresse de suivi.";
}

/* ---------------------------------------------------------------- */

function useCandidature(appId: string | null): { app: Application | null; opp: Opportunity | null } {
  const state = useAppState();
  if (!appId) return { app: null, opp: null };
  const app = Object.values(state.applications).find((a) => a.id === appId) ?? null;
  return { app, opp: app ? state.opportunities[app.opportunityId] ?? null : null };
}

function MailLine({ row, onRow, onGone }: { row: MailRow; onRow: (r: MailRow) => void; onGone: (id: string) => void }) {
  const store = useAppStore();
  const state = useAppState();
  const { app, opp } = useCandidature(row.applicationId ?? row.candidates[0] ?? null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<string>(row.applicationId ?? row.candidates[0] ?? "");
  const [step, setStep] = useState<string>(row.step ?? stepChoices(row.reading)[0] ?? "");
  const company = opp?.company ?? row.senderDomain;
  const why = row.fate === "pending" || row.fate === "dismissed" ? whyText(row, { company: opp?.company ?? null, statusLabel: statusLabel(app?.status) }) : null;
  const choices = row.candidates.map((id) => {
    const a = Object.values(state.applications).find((x) => x.id === id) ?? null;
    const o = a ? state.opportunities[a.opportunityId] : null;
    return { id, label: o ? `${o.company} · ${o.title}${a ? ` · ${statusLabel(a.status)}` : ""}` : "Candidature" };
  });
  const steps = stepChoices(row.reading);

  async function run<T extends { ok: boolean }>(op: () => Promise<T>, done: (r: T) => void, fail: string) {
    setBusy(true);
    try {
      const r = await op();
      if (r.ok) done(r);
      else toast.error(`${fail} : ${(r as unknown as { error: string }).error}`);
    } catch {
      toast.error(`${fail} : recharge la page puis réessaie.`);
    } finally {
      setBusy(false);
    }
  }

  const apply = () =>
    run(
      () => applyMailAction(row.id, row.applicationId ? null : pick || null, steps.length > 1 ? step : null),
      (r) => {
        if (!r.ok) return;
        onRow(r.row);
        void store.adoptMailEffect(r);
        toast.success(`Appliqué · ${company}`);
      },
      "Impossible d'appliquer",
    );
  const undo = () =>
    run(
      () => undoMailAction(row.id),
      (r) => {
        if (!r.ok) return;
        onRow(r.row);
        void store.adoptMailEffect(r);
        toast.success(`${READING_LABEL[row.reading]} annulé · ${company}`);
      },
      "Impossible d'annuler",
    );
  const dismiss = () =>
    run(() => dismissMailAction(row.id), (r) => r.ok && onRow(r.row), "Impossible d'écarter");
  const forget = () =>
    run(() => forgetMailAction(row.id), () => onGone(row.id), "Impossible d'effacer");

  const openFiche = opp ? () => store.openDrawer(opp.id) : undefined;
  return (
    <article className={`mail-row fate-${row.fate}`} aria-busy={busy}>
      <Tile company={company} size={24} />
      <div className="ag-body">
        <div className="ag-title">
          {openFiche ? (
            <button type="button" className="mail-open" onClick={openFiche} title="Ouvrir la fiche">
              {company}
            </button>
          ) : (
            company
          )}
          <span className="sep" aria-hidden="true">·</span>
          {READING_LABEL[row.reading]}
        </div>
        <div className="ag-meta">
          {effectText(row)}
          <span className="sep">·</span>
          <time dateTime={row.receivedAt}>{formatDateTime(row.receivedAt)}</time>
          <span className="sep">·</span>
          {row.senderDomain}
        </div>
        {row.subject ? <div className="ag-meta mail-subject">Objet : {row.subject}</div> : null}
        {row.quote ? <blockquote className="r-quote">« {row.quote} »</blockquote> : null}
        {why ? <p className="mail-why">{why}</p> : null}
        {row.link && row.fate === "applied" ? (
          <a className="block-link mail-link" href={row.link} target="_blank" rel="noopener noreferrer">
            {row.reading === "assessment" ? "Ouvrir le test" : "Ouvrir le lien"}
            <Icon name="arrow" size={13} strokeWidth={2} />
          </a>
        ) : null}
        {canApply(row) || canDismiss(row) || canUndo(row) ? (
          <div className="mail-acts">
            {canApply(row) && !row.applicationId && choices.length > 1 ? (
              <select className="field-in mail-select" aria-label="Candidature de cet e-mail" value={pick} onChange={(e) => setPick(e.target.value)}>
                {choices.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            ) : null}
            {canApply(row) && steps.length > 1 ? (
              <select className="field-in mail-select" aria-label="Type d'entretien" value={step} onChange={(e) => setStep(e.target.value)}>
                {steps.map((s) => (
                  <option key={s} value={s}>{STEP_CHOICE_LABEL[s] ?? s}</option>
                ))}
              </select>
            ) : null}
            {canApply(row) ? (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={apply}>Appliquer</button>
            ) : null}
            {canDismiss(row) ? (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={dismiss}>Écarter</button>
            ) : null}
            {canUndo(row) ? (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={undo}>Annuler</button>
            ) : null}
            <button type="button" className="btn btn-subtle btn-sm mail-forget" disabled={busy} onClick={forget} title="L'étape posée reste dans la candidature">
              Effacer du journal
            </button>
          </div>
        ) : null}
      </div>
      <span className={`state-badge mail-fate ${FATE_TONE[row.fate]}`}>{FATE_BADGE[row.fate]}</span>
    </article>
  );
}

/* ---------------------------------------------------------------- */

function GmailCard({ line }: { line: string | null }) {
  const id = useId();
  return (
    <section className="dcard" aria-labelledby={id}>
      <div className="dcard-head">
        <Icon name="inbox" size={15} className="dcard-ico" />
        <h2 id={id}>Boîte Gmail</h2>
        <span className="dcard-hint">{line ? "Connectée" : "Pas encore connectée"}</span>
      </div>
      <div className="mail-card-body">
        <p>{line ?? "Kairo ne l'a encore jamais lue."}</p>
        <p className="dim">
          Lue en lecture seule depuis ton Mac, toutes les 15 minutes, par ton abonnement Claude. Seuls les e-mails des plateformes de recrutement et de tes
          employeurs sont ouverts.
        </p>
        {!line ? (
          <p className="dim">
            Pour la connecter, dans <code>scraper/</code> : <code>uv run python mail_sync.py auth</code>, puis installe le LaunchAgent (docs/MAILSYNC.md).
          </p>
        ) : null}
      </div>
    </section>
  );
}

function ForwardCard({ initial, domain, line, nowIso }: { initial: MailScreen; domain: string | null; line: string | null; nowIso: string }) {
  const id = useId();
  const [token, setToken] = useState<string | null>(initial.inbound?.token ?? null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const address = forwardAddress(token, domain);
  const code = initial.inbound && confirmCodeShown(initial.inbound.confirmAt, nowIso) ? initial.inbound.confirmCode : null;

  async function ask(rotate: boolean) {
    setBusy(true);
    try {
      const r = await inboundAddressAction(rotate);
      if (r.ok) {
        setToken(r.token);
        if (rotate) toast.success("Nouvelle adresse : mets à jour ton filtre de transfert.");
      } else toast.error(r.error);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }
  const copy = (text: string, what: string) =>
    navigator.clipboard.writeText(text).then(
      () => toast.success(`${what} copié`),
      () => toast.error("Copie impossible : sélectionne le texte à la main."),
    );

  return (
    <section className="dcard" aria-labelledby={id}>
      <div className="dcard-head">
        <Icon name="send" size={15} className="dcard-ico" />
        <h2 id={id}>Adresse de suivi</h2>
      </div>
      <div className="mail-card-body">
        {!address ? (
          <>
            <p>Fais suivre tes e-mails de recruteurs à une adresse rien qu&apos;à toi : Kairo les lit et met tes candidatures à jour.</p>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => ask(false)}>Créer mon adresse de suivi</button>
          </>
        ) : (
          <>
            <p className="mail-address">
              <code>
                {address.split("@")[0]}
                <wbr />@{address.split("@")[1]}
              </code>
            </p>
            <div className="mail-acts">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => copy(address, "Adresse")}>Copier l&apos;adresse</button>
              {confirming ? (
                <>
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => ask(true)}>Changer l&apos;adresse</button>
                  <button type="button" className="btn btn-subtle btn-sm" onClick={() => setConfirming(false)}>Garder celle-ci</button>
                </>
              ) : (
                <button type="button" className="btn btn-subtle btn-sm" onClick={() => setConfirming(true)}>Changer d&apos;adresse</button>
              )}
            </div>
            {confirming ? <p className="mail-why">L&apos;ancienne adresse ne recevra plus rien : pense à mettre à jour ton filtre.</p> : null}
            <p className="dim">Ne la partage pas : un e-mail reçu à cette adresse peut changer tes candidatures.</p>
            {code ? (
              <p>Code de confirmation Gmail : <code>{code}</code> — colle-le dans Gmail pour valider le transfert.</p>
            ) : null}
            {line ? <p className="dim">{line}</p> : null}
            <ol className="mail-steps">
              <li>Gmail › Paramètres › Transfert et POP/IMAP › « Ajouter une adresse de transfert » : colle ton adresse.</li>
              <li>Gmail envoie un code à cette adresse : il s&apos;affiche ici, colle-le dans Gmail.</li>
              <li>
                Crée un filtre : dans « De », colle ceci, puis choisis « Transférer à » ton adresse. Ajoute les domaines de tes employeurs.
                <code className="mail-filter">{gmailFilter()}</code>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => copy(gmailFilter(), "Filtre")}>Copier le filtre</button>
              </li>
            </ol>
          </>
        )}
      </div>
    </section>
  );
}
