import type { Metadata } from "next";
import { LegalFooter } from "@/components/legal/legal-footer";
import { KairoLockup } from "@/components/shell/brand";
import { googleProviderEnabled } from "@/lib/auth-providers";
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

/** Page de connexion (hors shell) : Google ou magic link, mono-utilisateur. */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const [{ error }, google] = await Promise.all([searchParams, googleProviderEnabled()]);
  const urlError = error ? URL_ERRORS[error] : null;

  return (
    <main className="login-wrap">
      <div className="login-card panel">
        <KairoLockup height={30} />
        <div>
          <h1>Connexion</h1>
          <p className="login-lede">
            Kairo est un espace personnel : continue avec Google, ou reçois un lien
            de connexion par email.
          </p>
        </div>
        {urlError ? <p className="login-msg error" role="alert">{urlError}</p> : null}
        <GoogleButton enabled={google} />
        <div className="login-or" role="separator" aria-label="ou">
          <span>ou par email</span>
        </div>
        <LoginForm />
        <LegalFooter />
      </div>
    </main>
  );
}
