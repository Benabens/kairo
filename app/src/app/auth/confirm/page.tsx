import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { KairoLockup } from "@/components/shell/brand";
import { linkErrorInUrl, readEmailLink } from "@/lib/auth-link";
import { ConfirmForm } from "./confirm-form";

export const metadata: Metadata = {
  title: "Se connecter",
  robots: { index: false, follow: false },
  // L'adresse porte le jeton : jamais envoyée à une autre origine. `same-origin` et pas `no-referrer`,
  // qui ferait partir le POST du bouton avec `Origin: null` (refusé par /auth/verify).
  referrer: "same-origin",
};

/**
 * Arrivée d'un lien de connexion reçu par e-mail. Cette page NE CONSOMME RIEN : l'antivirus d'une
 * messagerie qui l'ouvre avant la personne repart sans avoir touché au jeton (lib/auth-link.ts).
 * Seul le bouton, un POST de même origine vers /auth/verify, connecte. Lien vide, abîmé, ou erreur
 * renvoyée par Supabase dans l'adresse : /login, qui ouvre « Entrer le code reçu ».
 */
export default async function ConfirmPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const failed = linkErrorInUrl(params);
  if (failed) redirect(`/login?error=${failed}`);
  const link = readEmailLink(params);
  if (!link) redirect("/login?error=invalid");
  const fields: Record<string, string> = { type: link.type };
  if (link.tokenHash) fields.token_hash = link.tokenHash;
  if (link.code) fields.code = link.code;
  if (link.next) fields.next = link.next;

  return (
    <main className="login-wrap">
      <div className="login-card panel">
        <KairoLockup height={28} />
        <div>
          <h1>Se connecter à Kairo</h1>
          <p className="login-lede">Dernière étape : confirme que c&apos;est bien toi.</p>
        </div>
        <ConfirmForm fields={fields} />
        <p className="login-hint">
          Pourquoi ce bouton ? L&apos;antivirus de ta messagerie ouvre parfois les liens avant toi. Sans ce
          clic, il ne peut pas utiliser ton lien à ta place. Tu n&apos;as rien demandé ? Ferme simplement
          cette page.
        </p>
      </div>
    </main>
  );
}
