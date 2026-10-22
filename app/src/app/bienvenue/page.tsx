import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { KairoLockup } from "@/components/shell/brand";
import { serverHasAccess, serverOnboarded } from "@/lib/data-server";
import { gmailConfig } from "@/lib/mail-gmail-server";
import { PAYWALL_PATH } from "@/lib/paywall";
import { WelcomeForm } from "./welcome-form";

export const metadata: Metadata = { title: "Bienvenue" };
export const dynamic = "force-dynamic";

/**
 * Accueil d'un nouveau compte (hors shell) : le profil de recherche, sans lequel la
 * notation n'a pas de sens. Un seul écran, une minute ; tout se modifie ensuite dans
 * Réglages. Un compte qui l'a déjà fait n'a rien à faire ici.
 */
export default async function WelcomePage() {
  // Paywall : sans abonnement, l'accueil ne s'écrit pas (la base le refuserait) — le paiement d'abord.
  if (!(await serverHasAccess())) redirect(PAYWALL_PATH);
  if (await serverOnboarded()) redirect("/");

  return (
    <main className="welcome-wrap">
      <div className="welcome">
        <KairoLockup height={28} />
        <header className="welcome-head">
          <h1>Dis à Kairo ce que tu cherches</h1>
          <p>
            Kairo note chaque offre d&apos;après ce profil. Une minute suffit, et tout se modifie ensuite
            dans Réglages.
          </p>
        </header>
        <WelcomeForm gmailOffered={gmailConfig() !== null} />
      </div>
    </main>
  );
}
