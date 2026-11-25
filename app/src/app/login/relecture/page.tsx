import type { Metadata } from "next";
import { LegalFooter } from "@/components/legal/legal-footer";
import { EntryFrame } from "@/components/onboarding/entry";
import { safeNextPath } from "@/lib/auth-link";
import { turnstileSiteKey } from "@/lib/captcha";
import { ReviewForm } from "./review-form";

export const metadata: Metadata = {
  title: "Connexion de relecture",
  robots: { index: false, follow: false },
};

/**
 * Connexion par mot de passe des comptes de RELECTURE des annuaires d'apps (lib/review-login.ts).
 * Liée de nulle part dans l'app ni sur la landing : l'adresse est donnée aux relecteurs avec les
 * identifiants (mcp/docs/annuaire-chatgpt.md). Dans le flux OAuth (`/oauth/consent` → `/login`),
 * le relecteur remplace `/login` par `/login/relecture` : le cookie de retour au consentement
 * survit, la connexion y ramène.
 */
export default async function ReviewLoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : null);

  return (
    <EntryFrame stage="login">
      <main className="login-wrap">
        <div className="login-card panel">
          <div>
            <h1>Connexion de relecture</h1>
            <p className="login-lede">
              Réservée aux comptes de démonstration remis aux équipes de relecture. Pour ton propre compte, passe
              par la page de connexion habituelle.
            </p>
          </div>
          <ReviewForm captchaSiteKey={turnstileSiteKey()} next={next} />
          <LegalFooter entry />
        </div>
      </main>
    </EntryFrame>
  );
}
