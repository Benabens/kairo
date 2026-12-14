import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { LegalFooter } from "@/components/legal/legal-footer";
import { EntryFrame } from "@/components/onboarding/entry";
import { bgOf } from "@/components/onboarding/entry-hero/copy";
import { signupOpen } from "@/lib/access";
import { attributionFromParams } from "@/lib/attribution";
import { safeNextPath } from "@/lib/auth-link";
import { googleProviderEnabled } from "@/lib/auth-providers";
import { turnstileSiteKey } from "@/lib/captcha";
import { embeddedBrowser, embeddedBrowserNotice } from "@/lib/in-app-browser";
import { LEGAL_PATHS } from "@/lib/legal";
import { LINK_ERRORS, LOGIN_URL_ERRORS } from "@/lib/login-errors";
import { GoogleButton } from "./google-button";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Connexion" };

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
  const [params, google, h] = await Promise.all([searchParams, googleProviderEnabled(), headers()]);
  const error = typeof params.error === "string" ? params.error : undefined;
  const urlError = error ? LOGIN_URL_ERRORS[error] : null;
  const next = safeNextPath(typeof params.next === "string" ? params.next : null);
  // Arrivée juste après « Supprimer définitivement » (Réglages) : la fin se dit, elle n'est pas muette.
  const deleted = params.compte === "supprime";
  // Google refuse les navigateurs intégrés (Outlook, Teams…) : on le dit avant le clic.
  const embedded = google === false ? null : embeddedBrowser(h.get("user-agent"));
  const open = signupOpen();
  // Source de la visite (utm, ref), venue de la landing : suit l'inscription (migration 191).
  const attribution = open ? attributionFromParams(params) : null;

  return (
    <EntryFrame stage="login" bg={bgOf(typeof params.bg === "string" ? params.bg : null)}>
      <main className="login-wrap">
        <div className="login-card panel">
          <div>
            <h1>{open ? "Entrer dans Kairo" : "Connexion"}</h1>
            <p className="login-lede">
              {open
                ? "Avec Google ou par email, sans mot de passe. Pas encore de compte ? Il est créé à ta première connexion."
                : "Kairo est un espace personnel : continue avec Google, ou reçois un lien et un code par email."}
            </p>
          </div>
          {deleted ? (
            <p className="login-msg ok" role="status">
              Ton compte et ses données sont supprimés. Un e&#8209;mail de confirmation est en route.
            </p>
          ) : null}
          {urlError ? <p className="login-msg error" role="alert">{urlError}</p> : null}
          {embedded ? <p className="login-msg warn" role="note">{embeddedBrowserNotice(embedded)}</p> : null}
          <GoogleButton enabled={google} attribution={attribution} />
          <div className="login-or" role="separator" aria-label="ou">
            <span>ou par email</span>
          </div>
          <LoginForm
            captchaSiteKey={turnstileSiteKey()}
            attribution={attribution}
            codeFirst={error ? LINK_ERRORS.has(error) : false}
            next={next}
          />
          {open ? (
            <p className="login-hint">
              En continuant, tu confirmes avoir 16 ans ou plus et tu acceptes les{" "}
              <Link href={LEGAL_PATHS.cgu}>conditions d&apos;utilisation</Link> et la{" "}
              <Link href={LEGAL_PATHS.privacy}>politique de confidentialité</Link>.
            </p>
          ) : null}
          <LegalFooter entry />
        </div>
      </main>
    </EntryFrame>
  );
}
