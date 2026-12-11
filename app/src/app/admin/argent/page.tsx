import { eur, percent } from "@/lib/admin/admin-core";
import { adminSupabase, loadAdminHome } from "@/lib/admin/server";
import { isLiveKey } from "@/lib/billing-server";
import { AdminHeader } from "@/components/admin/admin-tabs";

export const dynamic = "force-dynamic";

/** Argent : les chiffres de la v1, lus chez Stripe (refonte prévue dans un lot suivant). */
export default async function AdminMoneyPage() {
  const sb = await adminSupabase();
  const now = new Date();
  const { overview: o, money, stripeNote } = await loadAdminHome(sb, now);

  return (
    <main className="adm">
      <AdminHeader title="Argent" current="argent" sub={stripeNote ?? `Lu chez Stripe, en mode ${isLiveKey() ? "réel" : "test"}.`} />
      <dl className="adm-figures">
        <div>
          <dt>Abonnés payants</dt>
          <dd className="adm-fig">{money ? money.paying : o.subscribed}</dd>
          <dd className="adm-fig-sub">
            {money ? `${money.gifted} offert${money.gifted > 1 ? "s" : ""}` : "abonnements en cours"}
            {money?.failing ? ` · ${money.failing} paiement${money.failing > 1 ? "s" : ""} refusé${money.failing > 1 ? "s" : ""}` : ""}
            {o.blocked ? ` · ${o.blocked} suspendu${o.blocked > 1 ? "s" : ""}` : ""}
          </dd>
        </div>
        <div>
          <dt>Revenu mensuel</dt>
          <dd className="adm-fig">{money ? eur(money.mrrCents) : "—"}</dd>
          <dd className="adm-fig-sub">mois en cours, remises déduites</dd>
        </div>
        <div>
          <dt>Départs du mois</dt>
          <dd className="adm-fig">{money ? percent(money.churn.rate) : "—"}</dd>
          <dd className="adm-fig-sub">
            {money ? `${money.churn.ended} terminé${money.churn.ended > 1 ? "s" : ""} sur ${money.churn.atStart} en cours le 1er` : "Stripe absent"}
          </dd>
        </div>
        <div>
          <dt>Comptes</dt>
          <dd className="adm-fig">{o.accounts}</dd>
          <dd className="adm-fig-sub">
            {o.accounts_this_month} ce mois-ci · {o.onboarded} accueil{o.onboarded > 1 ? "s" : ""} fini{o.onboarded > 1 ? "s" : ""}
          </dd>
        </div>
      </dl>
    </main>
  );
}
