"use client";

/**
 * La fiche d'un compte, en panneau latéral (440 px ; plein écran sur mobile). Ce qui vient de la ligne
 * (abonnement, argent du mois, signaux) s'affiche tout de suite ; le reste des faits, la chronologie et le
 * coût par travail arrivent avec la fiche (deux appels). Ordre : faits, actions, chronologie, coût.
 * Aucun identifiant à l'écran.
 */
import { ago, eur, notRead } from "@/lib/admin/admin-core";
import type { AccountPanel, RegistryRow, TimelineEntry } from "@/lib/admin/accounts";
import { formatDateFull, formatDateTime } from "@/lib/format";
import { AccountPanelActions } from "./account-panel-actions";
import { AdminState } from "./block-state";
import { Bar } from "./skeletons";

const WHEN = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" });
const WHEN_YEAR = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Zurich" });

function when(iso: string, now: Date): string {
  const d = new Date(iso);
  return d.getUTCFullYear() === now.getUTCFullYear() ? WHEN.format(d) : WHEN_YEAR.format(d);
}

function Timeline({ entries, now }: { entries: TimelineEntry[]; now: Date }) {
  if (entries.length === 0) return <AdminState kind="empty">Aucun événement pour l’instant.</AdminState>;
  return (
    <ol className="acc-timeline">
      {entries.map((e) => (
        <li key={e.key} className={e.tone === "none" ? undefined : `is-${e.tone}`}>
          <time dateTime={e.at} title={formatDateTime(e.at)}>
            {when(e.at, now)}
          </time>
          <span className="acc-tl-title">{e.title}</span>
          {e.detail ? <span className="acc-tl-detail">{e.detail}</span> : null}
        </li>
      ))}
    </ol>
  );
}

function Fact({ label, children, tone }: { label: string; children: React.ReactNode; tone?: "warn" }) {
  return (
    <div className={tone ? `is-${tone}` : undefined}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Les quatre chiffres que seule la fiche connaît : leurs libellés tiennent leur place pendant la lecture,
    pour que les gestes et la chronologie ne descendent pas quand ils arrivent. */
const PANEL_FACTS = ["Coût d’IA depuis l’inscription", "Offres notées", "Candidatures", "Appels de Claude, 30 j"] as const;

/** La fiche en cours de lecture : ses deux sections sous leur vrai titre, leurs lignes en attente. */
function Skeleton() {
  return (
    <div aria-hidden="true" data-skeleton="">
      {["Chronologie", "Coût d’IA du mois, par travail"].map((title) => (
        <section key={title} className="acc-panel-sect">
          <h3>{title}</h3>
          <div className="acc-sk-rows">
            {["62%", "48%", "56%"].map((w) => (
              <p key={w}>
                <Bar w={w} />
              </p>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function AccountPanelView({
  row,
  panel,
  now,
  loading,
  error,
  billing,
  titleRef,
  asideRef,
  still,
  leaving,
  onClose,
  onRetry,
  onChanged,
  onDeleted,
}: {
  row: RegistryRow | null;
  panel: AccountPanel | null;
  /** L'heure du rendu serveur : « il y a 3 j » identique au serveur et au navigateur. */
  now: Date;
  loading: boolean;
  error: string | null;
  billing: boolean;
  titleRef: React.RefObject<HTMLHeadingElement | null>;
  asideRef: React.RefObject<HTMLElement | null>;
  /** Venue avec la page (son adresse chargée en entier) : aucune entrée. */
  still: boolean;
  /** Fermée à la souris, le temps de sa sortie : plus rien ne s'y clique ni ne s'y lit. */
  leaving: boolean;
  onClose: (e: React.MouseEvent) => void;
  onRetry: () => void;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const email = row?.email ?? panel?.email ?? null;
  // Ni ligne ni fiche, rien en cours : le compte n'existe plus (supprimé, ou adresse d'un autre).
  const gone = !row && !panel && !loading && !error;

  return (
    <aside
      ref={asideRef}
      className="acc-panel"
      data-entry={still ? "still" : undefined}
      data-leaving={leaving ? "" : undefined}
      inert={leaving}
      aria-labelledby="acc-panel-title"
      aria-busy={loading || undefined}
    >
      <header className="acc-panel-head">
        <div className="acc-panel-id">
          <h2 id="acc-panel-title" ref={titleRef} tabIndex={-1}>
            {gone ? "Compte introuvable" : email ?? (loading ? "Chargement…" : "Compte sans adresse")}
          </h2>
          {row ? (
            <p className="acc-panel-sub">
              <span className={`acc-state is-${row.subscription.tone}`}>{row.subscription.label}</span>
              {row.blocked ? <span className="acc-state is-fail">Suspendu</span> : null}
              <span>
                inscrit le {formatDateFull(row.createdAt)}
                {panel?.source ? ` · venu par ${panel.source}` : ""} · {row.onboarded ? "accueil fini" : "accueil non fini"}
              </span>
            </p>
          ) : null}
        </div>
        <button type="button" className="btn btn-ghost btn-sm acc-close" onClick={onClose}>
          Fermer <kbd>Échap</kbd>
        </button>
      </header>

      <div className="acc-panel-body">
        {gone ? <AdminState kind="empty">Ce compte n’existe plus, ou l’adresse ne mène à aucun compte.</AdminState> : null}
        {error ? (
          <p className="adm-error acc-panel-error" role="alert">
            {error}{" "}
            <button type="button" className="btn btn-text btn-sm" onClick={onRetry}>
              Réessayer
            </button>
          </p>
        ) : null}

        {row ? (
          <dl className="acc-facts">
            <Fact label="Revenu du mois">{row.revenueCents === null ? "—" : eur(row.revenueCents)}</Fact>
            <Fact label="Coût d’IA du mois">{eur(row.costCents)}</Fact>
            <Fact label="Marge du mois" tone={row.marginCents !== null && row.marginCents < 0 ? "warn" : undefined}>
              {row.marginCents === null ? "—" : eur(row.marginCents)}
            </Fact>
            <Fact label="Dernière activité">{ago(row.lastActivity, now)}</Fact>
            {panel ? (
              <>
                <Fact label={PANEL_FACTS[0]}>{eur(panel.costTotalCents)}</Fact>
                <Fact label={PANEL_FACTS[1]}>{panel.scoredOffers}</Fact>
                <Fact label={PANEL_FACTS[2]}>{panel.applications}</Fact>
                <Fact label={PANEL_FACTS[3]}>{panel.claudeCalls30d}</Fact>
              </>
            ) : loading ? (
              PANEL_FACTS.map((label) => (
                <Fact key={label} label={label}>
                  <Bar w="4ch" />
                </Fact>
              ))
            ) : null}
          </dl>
        ) : null}

        {row && row.signals.length > 1 ? (
          <p className="acc-panel-signals">
            {row.signals.map((s) => (
              <span key={s.key} className={`acc-signal is-${s.tone}`}>
                {s.label}
              </span>
            ))}
          </p>
        ) : null}

        {row && !row.isOwner ? (
          <AccountPanelActions
            key={row.id}
            userId={row.id}
            email={row.email}
            blocked={row.blocked}
            blockReason={panel?.blockReason ?? null}
            giftExtends={panel?.giftExtends ?? null}
            stripeUrl={panel?.stripeUrl ?? null}
            billing={billing}
            onChanged={onChanged}
            onDeleted={onDeleted}
          />
        ) : null}

        {loading && !panel ? <Skeleton /> : null}

        {panel ? (
          <>
            <section className="acc-panel-sect" aria-labelledby="acc-tl">
              <h3 id="acc-tl">Chronologie</h3>
              <Timeline entries={panel.timeline} now={now} />
              {panel.timelineMoves === "failed" ? (
                <AdminState kind="failed">{notRead("Les changements d’abonnement", "lus")}</AdminState>
              ) : panel.timelineMoves === "missing" ? (
                <AdminState kind="missing">Les changements d’abonnement s’ajouteront ici dès que la base les aura.</AdminState>
              ) : null}
            </section>

            <section className="acc-panel-sect" aria-labelledby="acc-cost">
              <h3 id="acc-cost">Coût d’IA du mois, par travail</h3>
              {panel.costByJob.length === 0 ? (
                <AdminState kind="empty">Aucun appel d’IA payant ce mois-ci.</AdminState>
              ) : (
                <table className="acc-cost">
                  <tbody>
                    {panel.costByJob.map((c) => (
                      <tr key={c.label}>
                        <th scope="row">{c.label}</th>
                        <td className="num">
                          {c.calls} appel{c.calls > 1 ? "s" : ""}
                        </td>
                        <td className="num">{eur(c.cents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        ) : null}
      </div>
    </aside>
  );
}
