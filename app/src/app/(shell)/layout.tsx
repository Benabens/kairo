import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerBootstrap, serverHasAccess, serverSpace } from "@/lib/data-server";
import { PAYWALL_PATH } from "@/lib/paywall";
import { ShellFallback } from "@/components/shell/shell-fallback";
import { ShellWait } from "@/components/shell/shell-wait";
import { AppStoreProvider } from "@/lib/store";
import { SpaceProvider } from "@/lib/space";
import { Sidebar } from "@/components/shell/sidebar";
import { Topbar } from "@/components/shell/topbar";
import { CommandMenu } from "@/components/shell/command-menu";
import { PageTransition } from "@/components/shell/page-transition";
import { DetailModal } from "@/components/modal/detail-modal";
import { OfferUrlSync } from "@/lib/offer-nav";
import { ContactModalSlot } from "@/components/reseau/contact-modal-slot";
import { NetworkStoreProvider } from "@/lib/reseau/store";
import { getServerNetwork } from "@/lib/reseau/server";
import { MailAttentionProvider } from "@/components/mail/mail-attention";
import { fetchMailAttention } from "@/lib/mail-actions";
import { NavPending } from "@/components/shell/nav-pending";
import { ViewAsBanner } from "@/components/view-as/view-as-banner";

// Données lues à CHAQUE requête : pas de prerender statique qui figerait un
// snapshot Supabase au moment du build (likes/déplacements doivent survivre
// à un rechargement, y compris derrière `next start`).
export const dynamic = "force-dynamic";

/**
 * Shell authentifié : le middleware garantit une session avant d'arriver ici. Le cadre (sidebar et
 * page en squelette) part tout de suite ; le shell lu dans la base le remplace dès qu'il arrive
 * (QA du 27/10 : rien ne s'affichait pendant les 5 à 8 s de la lecture).
 */
export default function ShellLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <Suspense fallback={<ShellFallback />}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}

async function Shell({ children }: Readonly<{ children: React.ReactNode }>) {
  // Le Réseau (schéma reseau) se lit en parallèle et ne bloque jamais le shell :
  // illisible → null, l'espace Réseau le dit, le reste de l'app s'affiche.
  // Paywall : la question part en même temps que les lectures (aucune attente de plus). Le
  // drapeau de la base suffit à renvoyer vers le paiement, même si celui de l'app est éteint.
  // La pastille du Courrier part avec le reste, sans être attendue (chantier perf-donnees, 27/11).
  const mailAttention = fetchMailAttention().catch(() => null);
  const [boot, network, space, access] = await Promise.all([getServerBootstrap(), getServerNetwork(), serverSpace(), serverHasAccess()]);
  if (!access) redirect(PAYWALL_PATH);
  // Jeton frais encore refusé par PostgREST (décalage d'horloge), ou base saturée : on attend
  // et on recharge seul — la session est intacte, rien à faire pour Ben.
  if ("pending" in boot) return <ShellWait reason={boot.pending} />;
  const initial = boot.data;
  // Nouveau compte : sans profil de recherche, la notation n'a pas de sens — l'accueil d'abord.
  if (!initial.profile.onboarded) redirect("/bienvenue");

  return (
    <AppStoreProvider initial={initial}>
      <NetworkStoreProvider initial={network}>
      <SpaceProvider initial={space}>
        <div className="app">
          <Sidebar />
          <div className="main">
            <Topbar />
            <NavPending />
            <MailAttentionProvider preload={mailAttention}>
              <PageTransition>{children}</PageTransition>
            </MailAttentionProvider>
          </div>
        </div>
        <DetailModal />
        <OfferUrlSync />
        <ContactModalSlot />
        <CommandMenu />
        <ViewAsBanner />
      </SpaceProvider>
      </NetworkStoreProvider>
    </AppStoreProvider>
  );
}
