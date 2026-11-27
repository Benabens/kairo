import type { Metadata } from "next";
import Link from "next/link";
import { KairoLockup } from "@/components/shell/brand";

export const metadata: Metadata = {
  title: "Ne plus recevoir le résumé du jour",
  robots: { index: false, follow: false },
  // L'adresse porte le jeton : jamais envoyée à une autre origine.
  referrer: "same-origin",
};

const SETTINGS = "/reglages#email-du-jour";

const OUTCOMES: Record<string, { title: string; text: string }> = {
  fait: {
    title: "C'est fait",
    text: "Tu ne recevras plus le résumé du jour. Tu peux le rallumer à tout moment dans Réglages.",
  },
  expire: {
    title: "Ce lien a expiré",
    text: "Pour ne plus recevoir le résumé du jour, coupe-le dans Réglages.",
  },
  invalide: {
    title: "Ce lien ne marche pas",
    text: "Il est sans doute incomplet. Pour ne plus recevoir le résumé du jour, coupe-le dans Réglages.",
  },
  indisponible: {
    title: "Ça n'a pas marché",
    text: "Kairo n'a pas pu enregistrer ta demande. Réessaie dans quelques minutes depuis l'e-mail, ou coupe le résumé dans Réglages.",
  },
};

/**
 * Arrivée du lien « Ne plus recevoir » du résumé du jour. Cette page NE CHANGE RIEN : l'antivirus
 * d'une messagerie qui l'ouvre avant la personne repart sans avoir coupé l'e-mail. Seul le bouton,
 * un POST vers /api/alerts/unsubscribe, l'éteint ; la route revient ici avec l'issue (`etat`).
 */
export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const token = one(params.t);
  const outcome = OUTCOMES[one(params.etat)] ?? (token ? null : OUTCOMES.invalide);

  return (
    <main className="login-wrap">
      <div className="login-card panel">
        <KairoLockup height={28} />
        {outcome ? (
          <>
            <div>
              <h1>{outcome.title}</h1>
              <p className="login-lede">{outcome.text}</p>
            </div>
            <p className="login-hint">
              <Link href={SETTINGS}>Ouvrir Réglages</Link>
            </p>
          </>
        ) : (
          <>
            <div>
              <h1>Ne plus recevoir le résumé du jour</h1>
              <p className="login-lede">
                Un clic, et Kairo arrête de t&apos;envoyer l&apos;e-mail de tes meilleures offres. Tu pourras le
                rallumer dans Réglages.
              </p>
            </div>
            <form method="post" action="/api/alerts/unsubscribe" className="login-form">
              <input type="hidden" name="t" value={token} />
              <button className="btn btn-primary btn-block" type="submit" autoFocus>
                Ne plus le recevoir
              </button>
            </form>
            <p className="login-hint">
              Pourquoi ce bouton ? L&apos;antivirus de ta messagerie ouvre parfois les liens avant toi : sans ce
              clic, rien ne change.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
