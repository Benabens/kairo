import type { Metadata } from "next";
import Link from "next/link";
import { adminSupabase } from "@/lib/admin/server";
import { billingEnabled } from "@/lib/billing-server";
import { AdminCommandMenu } from "@/components/admin/admin-command-menu";
import { requestedViewAs } from "@/lib/view-as";
import { VIEW_AS_STOP_PATH } from "@/lib/view-as-core";
import "@/styles/admin.css";
import "@/styles/admin-argent.css";
import "@/styles/admin-palette.css";
import "@/styles/admin-finition.css";

export const metadata: Metadata = { title: "Administration", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * Administration du propriétaire (hors shell). Tout autre compte reçoit la page introuvable : la
 * garde est ici (`isOwner()` demandé à la base) ET dans chaque RPC (migration 241).
 */
export default async function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await adminSupabase();
  const view = await requestedViewAs();
  return (
    <div className="adm-wrap">
      <nav className="adm-nav" aria-label="Administration">
        <Link href="/admin" className="adm-brand">
          Administration
        </Link>
        <div className="adm-nav-end">
          <AdminCommandMenu billing={billingEnabled()} />
          <Link href="/" className="btn btn-ghost btn-sm">
            Retour à Kairo
          </Link>
        </div>
      </nav>
      {view ? (
        <form className="adm-viewing" action={VIEW_AS_STOP_PATH} method="post">
          <span>
            Vue lecture seule ouverte sur <strong>{view.email || "un compte"}</strong>.
          </span>
          <button type="submit" className="btn btn-sm">
            Quitter la vue
          </button>
        </form>
      ) : null}
      {children}
    </div>
  );
}
