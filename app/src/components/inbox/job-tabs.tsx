"use client";

/**
 * Inbox, proposition « AIApply » (25/10/2026 — docs/refonte-aiapply/RAPPORT.md, capture
 * design-refs/aiapply/01-auto-apply-liste.jpg) : la bande d'état et les onglets de la liste.
 *
 * - Bande d'état (« Status · Applications Submitted · Job Matches Found ») : le scan (en cours,
 *   ou l'heure du dernier), les candidatures envoyées dans l'espace, les signaux nouveaux depuis
 *   ton dernier passage. Jamais le total du catalogue (décision de Ben du 13/10).
 * - Onglets (« All · Review Matches · Applied · Declined ») : À trier (les signaux : la vue servie
 *   par la base, inchangée), Wishlist, Envoyées, Ignorées — ces trois-là sont les candidatures de
 *   l'espace, déjà dans le store : rien de plus n'est lu, aucune migration.
 */
import { useMemo, type CSSProperties } from "react";
import { toast } from "sonner";
import { APPLICATION_STATUS_LABELS, isProvisionalScore, KANBAN_COLUMNS, scoreReasonText } from "@/lib/constants";
import { formatCount, formatDateShort, formatRelative } from "@/lib/format";
import { requestFicheAction } from "@/lib/fiche-intent";
import { runScan } from "@/lib/scan";
import { selectLastRun, selectTracked, useAppState, useAppStore } from "@/lib/store";
import type { ApplicationStatus, OpportunityWithApplication, Space } from "@/lib/types";
import { OfferLink, offerRowHandlers } from "@/components/ui/offer-link";
import { ScoreBadge, Tile } from "@/components/ui/atoms";
import { Icon } from "@/components/ui/icons";

export type JobTab = "sort" | "saved" | "sent" | "ignored";

export const JOB_TABS: { id: JobTab; label: string }[] = [
  { id: "sort", label: "À trier" },
  { id: "saved", label: "Wishlist" },
  { id: "sent", label: "Envoyées" },
  { id: "ignored", label: "Ignorées" },
];

/** Partie (envoyée) : tout ce qui a quitté la Wishlist, refus et silences compris. */
const SENT: ReadonlySet<ApplicationStatus> = new Set(["applied", "followed_up", "replied", "interview", "offer", "rejected", "ghosted"]);

type Rows = Record<Exclude<JobTab, "sort">, OpportunityWithApplication[]>;

/** Dernier mouvement connu d'une candidature (la colonne « Updated At » de la référence). */
function touchedAt(o: OpportunityWithApplication): string {
  const a = o.application!;
  return a.lastContactAt ?? a.appliedAt ?? o.scrapedAt;
}

export function useJobTabs(space: Space): { rows: Rows; counts: Record<Exclude<JobTab, "sort">, number> } {
  const state = useAppState();
  return useMemo(() => {
    const tracked = selectTracked(state, space);
    const by = (keep: (s: ApplicationStatus) => boolean) =>
      tracked.filter((o) => o.application && keep(o.application.status)).sort((a, b) => touchedAt(b).localeCompare(touchedAt(a)));
    const rows: Rows = {
      saved: by((s) => s === "saved"),
      sent: by((s) => SENT.has(s)),
      ignored: by((s) => s === "ignored"),
    };
    return { rows, counts: { saved: rows.saved.length, sent: rows.sent.length, ignored: rows.ignored.length } };
  }, [state, space]);
}

/** La bande d'état, sous l'en-tête de l'Inbox. `fresh` null : la vue n'est pas encore lue. */
export function InboxStatusStrip({ sent, fresh }: { sent: number; fresh: number | null }) {
  const state = useAppState();
  const store = useAppStore();
  const lastRun = selectLastRun(state);
  const scanning = state.scanning;
  return (
    <section className="status-strip" aria-label="État de la recherche">
      <div className="ss-cell">
        <h2 className="ss-label">Statut</h2>
        <div className="ss-state">
          <p className={`ss-live${scanning ? " scanning" : ""}`}>
            <span className="live-dot" aria-hidden="true" />
            <span>
              <b>{scanning ? "Scan en cours" : lastRun ? "À jour" : "Pas encore de scan"}</b>
              <span>
                {scanning
                  ? "Kairo relit tes sources"
                  : lastRun
                    ? <>Dernier scan <time dateTime={lastRun.startedAt} title={formatDateShort(lastRun.startedAt)}>{formatRelative(lastRun.startedAt)}</time> · chaque matin</>
                    : "Le premier passe demain matin"}
              </span>
            </span>
          </p>
          {state.owner ? (
            <button type="button" className="btn btn-ghost btn-sm btn-pill" onClick={() => runScan(store)} disabled={scanning} title="Relire toutes les sources maintenant">
              <Icon name="refresh" size={14} />
              {scanning ? "En cours…" : "Scanner"}
            </button>
          ) : null}
        </div>
      </div>
      <div className="ss-cell">
        <h2 className="ss-label">Candidatures envoyées</h2>
        <p className="ss-big">{formatCount(sent)}</p>
      </div>
      <div className="ss-cell">
        <h2 className="ss-label">Nouveaux signaux</h2>
        {fresh === null ? (
          <p className="ss-big sk-line" aria-label="Lecture en cours">
            <span className="sk" aria-hidden="true" />
          </p>
        ) : (
          <p className="ss-big">
            {formatCount(fresh)}
            <span className="ss-note">depuis ton dernier passage</span>
          </p>
        )}
      </div>
    </section>
  );
}

const STATUS_TONE: Partial<Record<ApplicationStatus, string>> = { rejected: "var(--danger)", ghosted: "var(--ink-3)", ignored: "var(--ink-3)" };

/** Couleur d'étape : celle de la colonne du Pipeline (la même information partout). */
function statusColor(s: ApplicationStatus): string {
  return STATUS_TONE[s] ?? KANBAN_COLUMNS.find((c) => c.statuses.includes(s))?.colorVar ?? "var(--ink-3)";
}

const EMPTY: Record<Exclude<JobTab, "sort">, string> = {
  saved: "Ta Wishlist est vide. « Wishlist » sur un signal l'y range.",
  sent: "Aucune candidature envoyée dans cet espace pour l'instant.",
  ignored: "Aucun signal ignoré dans cet espace.",
};

/** Les rangées d'un onglet de candidatures (Wishlist, Envoyées, Ignorées). */
export function TrackedRows({ tab, items }: { tab: Exclude<JobTab, "sort">; items: OpportunityWithApplication[] }) {
  const store = useAppStore();
  if (items.length === 0) {
    return (
      <section className="panel feed" id="jobs-panel" role="tabpanel" aria-labelledby={`jobs-tab-${tab}`}>
        <div className="empty" role="status">
          <p>{EMPTY[tab]}</p>
        </div>
      </section>
    );
  }
  return (
    <section className="panel feed" id="jobs-panel" role="tabpanel" aria-labelledby={`jobs-tab-${tab}`}>
      {items.map((o) => {
        const a = o.application!;
        const reason = scoreReasonText(o.scoreReason);
        const open = () => store.openDrawer(o.id);
        const row = offerRowHandlers(o.id, open);
        return (
          <article key={o.id} className="feed-row jobs-row has-olink" onClick={row.onClick} onAuxClick={row.onAuxClick}>
            <div className="j-co">
              <Tile company={o.company} size={24} />
              <span className="j-co-name">{o.company}</span>
              <span className="j-state is-step" style={{ "--st": statusColor(a.status) } as CSSProperties}>
                {APPLICATION_STATUS_LABELS[a.status]}
              </span>
            </div>
            <div className="f-body">
              <div className="f-title">
                <OfferLink id={o.id} onOpen={open} stretch>{o.title}</OfferLink>
                <ScoreBadge score={o.score} provisional={isProvisionalScore(o)} />
                <button type="button" className="why-i" title={reason} aria-label={`Pourquoi ce score : ${reason}`} onClick={(e) => { e.stopPropagation(); open(); }}>
                  <Icon name="info" size={14} />
                </button>
              </div>
              <div className="f-meta">{o.location}</div>
            </div>
            <span className="due f-due">
              <b>{formatRelative(touchedAt(o))}</b>
              {/* Au-delà de quelques semaines, le relatif EST la date : pas deux fois la même. */}
              {formatRelative(touchedAt(o)) !== formatDateShort(touchedAt(o)) ? <span className="mono">{formatDateShort(touchedAt(o))}</span> : null}
            </span>
            <div className="acts">
              {tab === "saved" ? (
                <>
                  <button
                    type="button"
                    className="btn-text danger"
                    onClick={(e) => {
                      e.stopPropagation();
                      store.setStatus(o.id, "ignored");
                      toast(`${o.company} retiré de la Wishlist`, { action: { label: "Annuler", onClick: () => store.setStatus(o.id, "saved") } });
                    }}
                  >
                    Ignorer
                  </button>
                  <button
                    type="button"
                    className="btn btn-go btn-sm btn-pill"
                    title="Postuler avec le copilote : la fiche s'ouvre et prépare le formulaire"
                    onClick={(e) => {
                      e.stopPropagation();
                      requestFicheAction(o.id, "open_copilot");
                      open();
                    }}
                  >
                    Postuler
                  </button>
                </>
              ) : tab === "ignored" ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-pill"
                  onClick={(e) => {
                    e.stopPropagation();
                    store.restoreToInbox(o.id, "ignored");
                    toast(`${o.company} remis dans l'Inbox`);
                  }}
                >
                  Remettre à trier
                </button>
              ) : (
                <button type="button" className="btn-text" onClick={(e) => { e.stopPropagation(); open(); }}>
                  <Icon name="pen" size={14} />
                  Ouvrir
                </button>
              )}
            </div>
          </article>
        );
      })}
    </section>
  );
}
