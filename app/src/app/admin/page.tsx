import Link from "next/link";
import { ago, auditLabel, eur, percent, spendCapUsd, usd } from "@/lib/admin/admin-core";
import { adminSupabase, loadAdminHome } from "@/lib/admin/server";
import { isLiveKey } from "@/lib/billing-server";
import { formatDateTime } from "@/lib/format";
import { AccountsTable } from "@/components/admin/accounts-table";
import { JobsTable } from "@/components/admin/jobs-table";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const sb = await adminSupabase();
  const now = new Date();
  const home = await loadAdminHome(sb, now);
  const { overview: o, money } = home;
  const cap = spendCapUsd(process.env.KAIRO_SPEND_CAP_USD);
  const spent = Number(o.ai_cost_month_usd) || 0;
  const used = Math.min(1, spent / cap);
  const meter = used >= 1 ? "fail" : used >= 0.8 ? "warn" : "ok";

  return (
    <main className="adm">
      <header className="adm-head">
        <h1>Vue d’ensemble</h1>
        <p className="adm-sub">
          {home.stripeNote ?? `Stripe en mode ${isLiveKey() ? "réel" : "test"}`} · lu {formatDateTime(now.toISOString())}
        </p>
      </header>

      <dl className="adm-figures">
        <div>
          <dt>Comptes</dt>
          <dd className="adm-fig">{o.accounts}</dd>
          <dd className="adm-fig-sub">
            {o.accounts_this_month} ce mois-ci · {o.onboarded} accueil{o.onboarded > 1 ? "s" : ""} fini{o.onboarded > 1 ? "s" : ""}
          </dd>
        </div>
        <div>
          <dt>Payants</dt>
          <dd className="adm-fig">{money ? money.paying : o.subscribed}</dd>
          <dd className="adm-fig-sub">
            {money ? `${money.gifted} offert${money.gifted > 1 ? "s" : ""}` : "abonnements en cours"}
            {money?.failing ? ` · ${money.failing} paiement${money.failing > 1 ? "s" : ""} échoué${money.failing > 1 ? "s" : ""}` : ""}
            {o.blocked ? ` · ${o.blocked} suspendu${o.blocked > 1 ? "s" : ""}` : ""}
          </dd>
        </div>
        <div>
          <dt>MRR</dt>
          <dd className="adm-fig">{money ? eur(money.mrrCents) : "—"}</dd>
          <dd className="adm-fig-sub">mois en cours, remises déduites</dd>
        </div>
        <div>
          <dt>Churn du mois</dt>
          <dd className="adm-fig">{money ? percent(money.churn.rate) : "—"}</dd>
          <dd className="adm-fig-sub">
            {money ? `${money.churn.ended} terminé${money.churn.ended > 1 ? "s" : ""} sur ${money.churn.atStart} en cours le 1er` : "Stripe absent"}
          </dd>
        </div>
        <div>
          <dt>Coût IA du mois</dt>
          <dd className="adm-fig">{usd(spent)}</dd>
          <dd className="adm-fig-sub">sur {usd(cap)} de plafond</dd>
          <dd className={`adm-meter is-${meter}`} aria-hidden="true">
            <span style={{ inlineSize: `${Math.round(used * 100)}%` }} />
          </dd>
        </div>
      </dl>

      <section className="adm-sect" aria-labelledby="adm-jobs">
        <div className="adm-sect-head">
          <h2 id="adm-jobs">À surveiller</h2>
          <p>Travaux d’IA en échec (14 jours) ou bloqués, tous comptes.</p>
        </div>
        {home.jobs.length === 0 ? (
          <p className="block-empty">Aucun travail en échec ni bloqué sur les 14 derniers jours.</p>
        ) : (
          <JobsTable jobs={home.jobs} now={now.toISOString()} showAccount />
        )}
      </section>

      <section className="adm-sect" aria-labelledby="adm-accounts">
        <div className="adm-sect-head">
          <h2 id="adm-accounts">Comptes</h2>
          <p>Coût IA en dollars, revenu et marge en euros, sur le mois en cours.</p>
        </div>
        <AccountsTable accounts={home.accounts} now={now.toISOString()} />
      </section>

      <section className="adm-sect" aria-labelledby="adm-audit">
        <div className="adm-sect-head">
          <h2 id="adm-audit">Journal</h2>
          <p>Tes dernières actions sur les comptes.</p>
        </div>
        {home.audit.length === 0 ? (
          <p className="block-empty">Rien pour l’instant : chaque action sur un compte s’inscrit ici.</p>
        ) : (
          <ol className="adm-journal">
            {home.audit.map((a, i) => (
              <li key={`${a.at}-${i}`}>
                <time dateTime={a.at} title={formatDateTime(a.at)}>
                  {ago(a.at, now)}
                </time>
                <span>{auditLabel(a.action, a.detail ?? {})}</span>
                {a.target_user && a.email ? (
                  <Link href={`/admin/comptes/${a.target_user}`}>{a.email}</Link>
                ) : a.target_user ? (
                  <span className="adm-quiet">compte supprimé</span>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
