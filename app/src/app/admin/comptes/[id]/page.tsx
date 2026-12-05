import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ago,
  auditLabel,
  eur,
  giftMode,
  jobLabel,
  marginCents,
  sourceLabel,
  STATE_LABELS,
  STATE_TONES,
  usd,
  type StripeSubscriptionFacts,
} from "@/lib/admin/admin-core";
import { adminSupabase, loadAccount } from "@/lib/admin/server";
import { stripeCustomerUrl } from "@/lib/admin/stripe-admin";
import { billingEnabled } from "@/lib/billing-server";
import { formatDateFull, formatDateTime } from "@/lib/format";
import { BlockForm, GiftMonthsForm, ViewAsButton } from "@/components/admin/account-actions";
import { JobsTable } from "@/components/admin/jobs-table";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const MONTH = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });

function giftNote(sub: StripeSubscriptionFacts | null): string {
  const mode = giftMode(sub);
  if (mode === "coupon") return "Abonnement mensuel : les prochaines factures passent à 0 € pendant ces mois, puis le prix normal reprend.";
  if (mode === "extend") return "La prochaine échéance est repoussée d’autant : rien n’est prélevé d’ici là.";
  return "Pas d’abonnement en cours : un abonnement offert, sans carte, qui s’arrête seul à son terme. Aucun prélèvement.";
}

export default async function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const sb = await adminSupabase();
  const now = new Date();
  const detail = await loadAccount(sb, id, now);
  if (!detail) notFound();
  const { account: a } = detail;
  const source = sourceLabel(a);
  const seen = a.last_seen_at ?? a.last_sign_in_at;
  const stripe = billingEnabled();
  const thisMonth = detail.costByMonth[0]?.month?.slice(0, 7) === now.toISOString().slice(0, 7) ? detail.costByMonth[0] : null;

  return (
    <main className="adm">
      <p className="adm-back">
        <Link href="/admin">← Vue d’ensemble</Link>
      </p>
      <header className="adm-head">
        <h1 className="adm-email">{a.email ?? "Compte sans adresse"}</h1>
        <p className="adm-sub">
          {a.is_owner ? (
            <span className="health-mark">Propriétaire</span>
          ) : (
            <span className={`health-mark${STATE_TONES[a.state] === "none" ? "" : ` is-${STATE_TONES[a.state]}`}`}>{STATE_LABELS[a.state]}</span>
          )}
          {a.blocked_at ? <span className="health-mark is-fail adm-mark-gap">Suspendu</span> : null}
          <span className="adm-sub-text">
            inscrit le {formatDateFull(a.created_at)}
            {source ? ` · venu par ${source}` : ""} · {a.onboarded_at ? "accueil fini" : "accueil non fini"} · actif {ago(seen, now)}
          </span>
        </p>
      </header>

      <dl className="adm-facts">
        <div>
          <dt>Offres notées</dt>
          <dd>{a.scored_offers}</dd>
        </div>
        <div>
          <dt>Candidatures</dt>
          <dd>{a.applications}</dd>
        </div>
        <div>
          <dt>Appels de Claude, 30 j</dt>
          <dd>{a.mcp_calls_30d}</dd>
        </div>
        <div>
          <dt>Abonnement</dt>
          <dd>
            {a.is_owner
              ? "abonnement Claude"
              : a.current_period_end && a.subscribed
                ? `${a.cancel_at_period_end ? "s’arrête" : "renouvelé"} le ${formatDateFull(a.trial_end ?? a.current_period_end)}`
                : "aucun en cours"}
          </dd>
        </div>
      </dl>

      <section className="adm-sect" aria-labelledby="adm-money">
        <div className="adm-sect-head">
          <h2 id="adm-money">Coût et revenu</h2>
          <p>{detail.stripeNote ?? "Coût IA en dollars (facturé par les fournisseurs), revenu et marge en euros."}</p>
        </div>
        <div className="stats-scroll" tabIndex={0} role="region" aria-label="Coût et revenu">
          <table className="stats adm-table">
            <thead>
              <tr>
                <th scope="col">Période</th>
                <th scope="col" className="num">
                  Coût IA
                </th>
                <th scope="col" className="num">
                  Revenu
                </th>
                <th scope="col" className="num">
                  Marge
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Ce mois-ci</th>
                <td className="num">{usd(thisMonth?.usd ?? 0)}</td>
                <td className="num">{a.revenueMonthCents === null ? "—" : eur(a.revenueMonthCents)}</td>
                <td className={`num${(a.marginMonthCents ?? 0) < 0 ? " adm-neg" : ""}`}>
                  {a.revenueMonthCents === null ? "—" : eur(marginCents(a.revenueMonthCents, thisMonth?.usd ?? 0))}
                </td>
              </tr>
              <tr>
                <th scope="row">Depuis l’inscription</th>
                <td className="num">{usd(a.ai_cost_total_usd)}</td>
                <td className="num">{a.revenueTotalCents === null ? "—" : eur(a.revenueTotalCents)}</td>
                <td className={`num${(a.marginTotalCents ?? 0) < 0 ? " adm-neg" : ""}`}>
                  {a.marginTotalCents === null ? "—" : eur(a.marginTotalCents)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="stats-note">
          Revenu du mois : la part mensuelle de l’abonnement, remise déduite (79 € par an comptent 6,58 €). Depuis l’inscription : ce que Stripe a
          réellement encaissé.
        </p>

        {detail.costByMonth.length > 0 ? (
          <div className="adm-split">
            <div>
              <h3 className="adm-h3">Par mois</h3>
              <table className="stats adm-table adm-mini">
                <tbody>
                  {detail.costByMonth.map((m) => (
                    <tr key={m.month}>
                      <th scope="row">{MONTH.format(new Date(m.month))}</th>
                      <td className="num">{m.calls} appel{m.calls > 1 ? "s" : ""}</td>
                      <td className="num">{usd(m.usd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <h3 className="adm-h3">Ce mois-ci, par travail</h3>
              {detail.costByKindMonth.length === 0 ? (
                <p className="block-empty">Aucun appel payant ce mois-ci.</p>
              ) : (
                <table className="stats adm-table adm-mini">
                  <tbody>
                    {detail.costByKindMonth.map((k) => (
                      <tr key={k.kind}>
                        <th scope="row">{jobLabel(k.kind)}</th>
                        <td className="num">{k.calls} appel{k.calls > 1 ? "s" : ""}</td>
                        <td className="num">{usd(k.usd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        ) : (
          <p className="block-empty">Aucun appel d’IA payant pour ce compte.</p>
        )}
      </section>

      <section className="adm-sect" aria-labelledby="adm-actions">
        <div className="adm-sect-head">
          <h2 id="adm-actions">Actions</h2>
          <p>Chacune s’inscrit au journal de ce compte.</p>
        </div>
        <div className="adm-actions">
          <ViewAsButton userId={a.user_id} disabled={a.is_owner} />
          {a.is_owner ? null : (
            <GiftMonthsForm
              userId={a.user_id}
              disabled={!stripe}
              note={
                !stripe
                  ? "Stripe n’est pas configuré ici."
                  : detail.stripeNote
                    ? "Stripe n’a pas répondu : la façon d’offrir sera choisie au moment de l’envoi."
                    : giftNote(detail.subscription)
              }
            />
          )}
          {a.is_owner ? null : <BlockForm userId={a.user_id} blocked={Boolean(a.blocked_at)} reason={detail.blockReason} />}
          <div className="adm-action">
            <div className="adm-action-text">
              <h3>Stripe</h3>
              <p>
                {a.stripe_customer_id
                  ? "Factures, moyen de paiement, remboursements : tout se fait dans le tableau de bord."
                  : "Ce compte n’a jamais ouvert de paiement : il n’existe pas encore chez Stripe."}
              </p>
            </div>
            <div className="adm-action-do">
              {a.stripe_customer_id && stripe ? (
                <a className="btn btn-ghost btn-sm" href={stripeCustomerUrl(a.stripe_customer_id)} target="_blank" rel="noopener noreferrer">
                  Ouvrir dans Stripe
                </a>
              ) : null}
            </div>
          </div>
          {a.is_owner ? null : (
            <div className="adm-action">
              <div className="adm-action-text">
                <h3>Supprimer le compte</h3>
                <p>
                  La personne supprime son compte elle-même, dans Réglages › Supprimer mon compte. Pas de suppression depuis l’administration.
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="adm-sect" aria-labelledby="adm-acc-jobs">
        <div className="adm-sect-head">
          <h2 id="adm-acc-jobs">Travaux récents</h2>
          <p>Les 30 derniers travaux d’IA du compte, et tout travail bloqué.</p>
        </div>
        {detail.jobs.length === 0 ? (
          <p className="block-empty">Aucun travail d’IA pour ce compte.</p>
        ) : (
          <JobsTable jobs={detail.jobs} now={now.toISOString()} />
        )}
      </section>

      <section className="adm-sect" aria-labelledby="adm-acc-audit">
        <div className="adm-sect-head">
          <h2 id="adm-acc-audit">Journal</h2>
          <p>Tes actions sur ce compte.</p>
        </div>
        {detail.audit.length === 0 ? (
          <p className="block-empty">Aucune action sur ce compte pour l’instant.</p>
        ) : (
          <ol className="adm-journal">
            {detail.audit.map((e, i) => (
              <li key={`${e.at}-${i}`}>
                <time dateTime={e.at} title={formatDateTime(e.at)}>
                  {formatDateTime(e.at)}
                </time>
                <span>{auditLabel(e.action, e.detail ?? {})}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
