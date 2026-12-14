import { readRegistryParams } from "@/lib/admin/accounts";
import { unreadLine, unreadOf } from "@/lib/admin/admin-core";
import { adminSupabase, loadAccountPanel, loadRegistry } from "@/lib/admin/server";
import { billingEnabled } from "@/lib/billing-server";
import { logEvent } from "@/lib/log";
import { AccountsRegistry } from "@/components/admin/accounts-registry";
import { AdminPageHead } from "@/components/admin/admin-page-head";
import { AdminState } from "@/components/admin/block-state";
import "@/styles/admin-comptes.css";

export const dynamic = "force-dynamic";

/**
 * Comptes : le registre. Deux appels parallèles pour la liste (comptes, argent par compte), deux de plus
 * quand l'adresse ouvre une fiche (`?compte=`). Le journal a sa page (`/admin/journal`). Aucun appel à Stripe.
 * Comptes illisibles : la page le dit à la place du registre (ni « aucun compte », ni puces à zéro). Fiche
 * illisible au chargement : le panneau la relit lui-même et, si elle rate encore, propose de réessayer.
 */
/** Fiche illisible au chargement : tracée (sans adresse ni contenu), puis laissée au panneau, qui la relit. */
function panelUnread(err: unknown): null {
  logEvent("warn", "admin.panel_failed", { error: err instanceof Error ? err.name : typeof err });
  return null;
}

export default async function AdminAccountsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sb = await adminSupabase();
  const now = new Date();
  const state = readRegistryParams(await searchParams);
  const [registry, panel] = await Promise.all([
    loadRegistry(sb, now),
    state.account ? loadAccountPanel(sb, state.account, now).catch(panelUnread) : null,
  ]);

  if (registry.rows.kind !== "read") {
    return (
      <main className="adm adm-comptes">
        <AdminPageHead title="Comptes" />
        <AdminState kind={unreadOf(registry.rows)} lead>
          {unreadLine(unreadOf(registry.rows), "Les comptes", "lus")}
        </AdminState>
      </main>
    );
  }

  return (
    <main className="adm adm-comptes">
      <AdminPageHead title="Comptes" />
      <AccountsRegistry
        rows={registry.rows.value}
        now={now.toISOString()}
        money={registry.money}
        initialPanel={panel}
        billing={billingEnabled()}
      />
    </main>
  );
}
