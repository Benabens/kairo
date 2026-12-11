import { auditLabel } from "@/lib/admin/admin-core";
import { journalTarget, readRegistryParams } from "@/lib/admin/accounts";
import { adminSupabase, loadAccountPanel, loadRegistry } from "@/lib/admin/server";
import { billingEnabled } from "@/lib/billing-server";
import { AccountsRegistry, type JournalLine } from "@/components/admin/accounts-registry";
import { AdminHeader } from "@/components/admin/admin-tabs";
import "@/styles/admin-comptes.css";

export const dynamic = "force-dynamic";

/**
 * Comptes : le registre. Trois appels parallèles pour la liste (comptes, argent par compte, journal),
 * deux de plus quand l'adresse ouvre une fiche (`?compte=`). Aucun appel à Stripe.
 */
export default async function AdminAccountsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sb = await adminSupabase();
  const now = new Date();
  const state = readRegistryParams(await searchParams);
  const [registry, panel] = await Promise.all([loadRegistry(sb, now), state.account ? loadAccountPanel(sb, state.account, now) : null]);
  const journal: JournalLine[] = registry.audit.map((a, i) => ({
    key: `${a.at}-${i}`,
    at: a.at,
    text: auditLabel(a.action, a.detail ?? {}),
    target: journalTarget(a),
  }));

  return (
    <main className="adm adm-comptes">
      <AdminHeader title="Comptes" current="comptes" />
      <AccountsRegistry
        rows={registry.rows}
        now={now.toISOString()}
        moneyKnown={registry.moneyKnown}
        journal={journal}
        initialPanel={panel}
        billing={billingEnabled()}
      />
    </main>
  );
}
