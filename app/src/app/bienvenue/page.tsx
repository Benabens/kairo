import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { KairoLockup } from "@/components/shell/brand";
import { serverHasAccess, serverOnboarded } from "@/lib/data-server";
import { fetchGmailState } from "@/lib/mail-actions";
import { gmailFull } from "@/lib/mail-gmail";
import { PAYWALL_PATH } from "@/lib/paywall";
import { WelcomeForm } from "./welcome-form";

export const metadata: Metadata = { title: "Bienvenue" };
export const dynamic = "force-dynamic";

/**
 * Accueil d'un nouveau compte (hors shell) : le profil de recherche, sans lequel la
 * notation n'a pas de sens. Un seul écran, une minute ; tout se modifie ensuite dans
 * Réglages. Un compte qui l'a déjà fait n'a rien à faire ici.
 */
export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ abonnement?: string }> }) {
  const { abonnement } = await searchParams;
  // Paywall : sans abonnement, l'accueil ne s'écrit pas (la base le refuserait) — le paiement d'abord.
  if (!(await serverHasAccess())) redirect(PAYWALL_PATH);
  if (await serverOnboarded()) redirect("/");
  // Gmail proposé seulement s'il est ouvert et qu'il reste de la place (sinon : Courrier le dira).
  const gmail = await fetchGmailState();
  const gmailOffered = gmail.available && gmail.configured && !gmailFull(gmail);

  return (
    <main className="welcome-wrap">
      <div className="welcome">
        <KairoLockup height={28} />
        <header className="welcome-head">
          {abonnement === "actif" ? (
            <p className="login-msg ok" role="status">
              Ton abonnement Kairo Pro est actif.
            </p>
          ) : null}
          <h1>Dis à Kairo ce que tu cherches</h1>
          <p>
            Kairo note chaque offre d&apos;après ce profil. Une minute suffit, et tout se modifie ensuite
            dans Réglages.
          </p>
        </header>
        <WelcomeForm gmailOffered={gmailOffered} />
      </div>
    </main>
  );
}
