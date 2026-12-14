import { readRegistryParams } from "@/lib/admin/accounts";
import { adminSupabase, loadAccountPanel, loadRegistry } from "@/lib/admin/server";
import { billingEnabled } from "@/lib/billing-server";
import { AccountsRegistry } from "@/components/admin/accounts-registry";
import { AdminPageHead } from "@/components/admin/admin-page-head";
import "@/styles/admin-comptes.css";

export const dynamic = "force-dynamic";

/**
 * Comptes : le registre. Deux appels parallèles pour la liste (comptes, argent par compte), deux de plus
 * quand l'adresse ouvre une fiche (`?compte=`). Le journal a sa page (`/admin/journal`). Aucun appel à Stripe.
 */
export default async function AdminAccountsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sb = await adminSupabase();
  const now = new Date();
  const state = readRegistryParams(await searchParams);
  const [registry, panel] = await Promise.all([loadRegistry(sb, now), state.account ? loadAccountPanel(sb, state.account, now) : null]);

  return (
    <main className="adm adm-comptes">
      <AdminPageHead title="Comptes" />
      <AccountsRegistry
        rows={registry.rows}
        now={now.toISOString()}
        moneyKnown={registry.moneyKnown}
        initialPanel={panel}
        billing={billingEnabled()}
      />
    </main>
  );
}
