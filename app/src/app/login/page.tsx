import type { Metadata } from "next";
import { KairoLockup } from "@/components/shell/brand";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Connexion" };

const URL_ERRORS: Record<string, string> = {
  forbidden: "Cette adresse n'est pas autorisée sur ce Kairo.",
  invalid: "Lien invalide ou expiré — redemande un lien.",
  session: "Session expirée ou invalide — reconnecte-toi.",
};

/** Page de connexion (hors shell) : magic link, mono-utilisateur. */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const urlError = error ? URL_ERRORS[error] : null;

  return (
    <main className="login-wrap">
      <div className="login-card panel">
        <KairoLockup height={30} />
        <div>
          <h1>Connexion</h1>
          <p className="login-lede">
            Kairo est un espace personnel. Entre ton adresse : tu recevras un
            lien de connexion par email.
          </p>
        </div>
        {urlError ? <p className="login-msg error" role="alert">{urlError}</p> : null}
        <LoginForm />
      </div>
    </main>
  );
}
