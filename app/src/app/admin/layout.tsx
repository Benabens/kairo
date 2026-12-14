import type { Metadata } from "next";
import { spendCapUsd } from "@/lib/admin/admin-core";
import { readOverview } from "@/lib/admin/morning";
import { ADMIN_SIDE_BOOT, navBadges } from "@/lib/admin/nav";
import { adminSessionUser, adminSupabase, loadOverview } from "@/lib/admin/server";
import { billingEnabled } from "@/lib/billing-server";
import { AdminCommandMenu } from "@/components/admin/admin-command-menu";
import { SidebarWithBadges } from "@/components/admin/sidebar-badges";
import { NavPending } from "@/components/shell/nav-pending";
import { requestedViewAs } from "@/lib/view-as";
import { VIEW_AS_STOP_PATH } from "@/lib/view-as-core";
import "@/styles/admin.css";
import "@/styles/admin-argent.css";
import "@/styles/admin-palette.css";
import "@/styles/admin-finition.css";
import "@/styles/admin-shell.css";
import "@/styles/admin-etats.css";

export const metadata: Metadata = { title: "Administration", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * Administration du propriétaire (hors shell), admin v3 : une barre latérale, puis la page. Tout autre
 * compte reçoit la page introuvable : la garde (`adminSupabase()`, `isOwner()` demandé à la base) est le
 * premier geste, avant toute lecture, ET dans chaque RPC (migration 241).
 *
 * La barre n'ajoute qu'un appel : la vue d'ensemble, lue ici une fois (sous `cache()`, donc partagée avec
 * la page qui la lit aussi), d'où sortent les pastilles. Passer d'une section à l'autre ne relit pas cette
 * mise en page (zéro appel) ; un geste l'invalide (`revalidatePath('/admin', 'layout')`) ; le retour sur
 * l'onglet la relit au plus une fois par minute.
 *
 * La mise en page n'attend pas cette lecture : la garde passée, la barre part tout de suite, sans pastille,
 * et la page montre son squelette ; les pastilles arrivent à leur place réservée (elles ne poussent rien),
 * dans la même barre, jamais démontée (`SidebarWithBadges` reçoit la lecture en cours, pas son résultat).
 * Si la lecture échoue, elle est tracée (`admin.read_failed`, sans adresse ni contenu) et Argent, IA et
 * Santé portent un point neutre « état non lu » : la barre ne dit jamais « tout va bien » sans l'avoir lu.
 */
type Sb = Awaited<ReturnType<typeof adminSupabase>>;

/** Les pastilles : le même appel que la page (`cache()`), lancé ici, attendu par la barre seule. */
async function badgesOf(sb: Sb) {
  const ctx = { capUsd: spendCapUsd(process.env.KAIRO_SPEND_CAP_USD), now: new Date() };
  try {
    const overview = await loadOverview(sb);
    return navBadges(overview.kind === "read" ? readOverview(overview.value) : null, ctx);
  } catch {
    // Une promesse rejetée traverserait jusqu'au navigateur : illisible vaut « non lu », comme une lecture ratée.
    return navBadges(null, ctx);
  }
}

export default async function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const sb = await adminSupabase();
  const [view, user] = await Promise.all([requestedViewAs(), adminSessionUser(sb)]);
  return (
    <div className="adm-shell">
      {/* L'état replié de la barre, posé avant son premier rendu : aucun saut. */}
      <script dangerouslySetInnerHTML={{ __html: ADMIN_SIDE_BOOT }} />
      <SidebarWithBadges badges={badgesOf(sb)} user={user} />
      <div className="adm-wrap">
        <div className="adm-progress">
          <NavPending />
        </div>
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
      <AdminCommandMenu billing={billingEnabled()} />
    </div>
  );
}
