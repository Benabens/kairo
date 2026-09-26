import { getServerBootstrap } from "@/lib/data-server";
import { ClockSkewWait } from "@/components/shell/clock-skew-wait";
import { AppStoreProvider } from "@/lib/store";
import { SpaceProvider } from "@/lib/space";
import { Sidebar } from "@/components/shell/sidebar";
import { Topbar } from "@/components/shell/topbar";
import { CommandMenu } from "@/components/shell/command-menu";
import { PageTransition } from "@/components/shell/page-transition";
import { DetailModal } from "@/components/modal/detail-modal";

// Données lues à CHAQUE requête : pas de prerender statique qui figerait un
// snapshot Supabase au moment du build (likes/déplacements doivent survivre
// à un rechargement, y compris derrière `next start`).
export const dynamic = "force-dynamic";

/** Shell authentifié : le middleware garantit une session avant d'arriver ici. */
export default async function ShellLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const boot = await getServerBootstrap();
  // Jeton frais encore refusé par PostgREST (décalage d'horloge) : on attend
  // et on recharge seul — la session est intacte, rien à faire pour Ben.
  if ("pending" in boot) return <ClockSkewWait />;
  const initial = boot.data;

  return (
    <AppStoreProvider initial={initial}>
      <SpaceProvider>
        <div className="app">
          <Sidebar />
          <div className="main">
            <Topbar />
            <PageTransition>{children}</PageTransition>
          </div>
        </div>
        <DetailModal />
        <CommandMenu />
      </SpaceProvider>
    </AppStoreProvider>
  );
}
