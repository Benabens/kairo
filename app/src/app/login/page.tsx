import type { Metadata } from "next";
import Link from "next/link";
import { LegalFooter } from "@/components/legal/legal-footer";
import { KairoLockup } from "@/components/shell/brand";
import { signupOpen } from "@/lib/access";
import { attributionFromParams } from "@/lib/attribution";
import { googleProviderEnabled } from "@/lib/auth-providers";
import { turnstileSiteKey } from "@/lib/captcha";
import { LEGAL_PATHS } from "@/lib/legal";
import { GoogleButton } from "./google-button";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Connexion" };

const URL_ERRORS: Record<string, string> = {
  forbidden: "Ce compte n'est pas autorisé sur ce Kairo.",
  invalid: "Lien invalide ou expiré — redemande un lien.",
  session: "Session expirée ou invalide — reconnecte-toi.",
  network:
    "Le service de connexion ne répond pas pour l'instant. Ta session est conservée : recharge la page dans un instant.",
  oauth: "Connexion Google refusée ou annulée — réessaie, ou demande un lien par email.",
};

/**
 * Page de connexion (hors shell) : Google ou lien par email. Inscriptions fermées
 * (KAIRO_SIGNUP_OPEN faux, le défaut) : l'espace personnel de Ben. Ouvertes : la même
 * page connecte un compte existant ou en crée un — pas de formulaire d'inscription à part.
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, google] = await Promise.all([searchParams, googleProviderEnabled()]);
  const error = typeof params.error === "string" ? params.error : undefined;
  const urlError = error ? URL_ERRORS[error] : null;
  const open = signupOpen();
  // Source de la visite (utm, ref), venue de la landing : suit l'inscription (migration 131).
  const attribution = open ? attributionFromParams(params) : null;

  return (
    <main className="login-wrap">
      <div className="login-card panel">
        <KairoLockup height={28} />
        <div>
          <h1>{open ? "Entrer dans Kairo" : "Connexion"}</h1>
          <p className="login-lede">
            {open
              ? "Avec Google ou par email, sans mot de passe. Pas encore de compte ? Il est créé à ta première connexion."
              : "Kairo est un espace personnel : continue avec Google, ou reçois un lien de connexion par email."}
          </p>
        </div>
        {urlError ? <p className="login-msg error" role="alert">{urlError}</p> : null}
        <GoogleButton enabled={google} attribution={attribution} />
        <div className="login-or" role="separator" aria-label="ou">
          <span>ou par email</span>
        </div>
        <LoginForm captchaSiteKey={turnstileSiteKey()} attribution={attribution} />
        {open ? (
          <p className="login-hint">
            En continuant, tu confirmes avoir 16 ans ou plus et tu acceptes les{" "}
            <Link href={LEGAL_PATHS.cgu}>conditions d&apos;utilisation</Link> et la{" "}
            <Link href={LEGAL_PATHS.privacy}>politique de confidentialité</Link>.
          </p>
        ) : null}
        <LegalFooter />
      </div>
    </main>
  );
}
