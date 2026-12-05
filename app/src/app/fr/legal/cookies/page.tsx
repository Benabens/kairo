import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL, LANDING_HOST, LEGAL_PATHS } from "@/lib/legal";

export const metadata: Metadata = { title: "Cookies" };

export default function CookiesPage() {
  return (
    <>
      <h1>Cookies</h1>
      <p className="legal-lede">
        Kairo ne dépose que des cookies strictement nécessaires à son fonctionnement. Aucun traceur publicitaire,
        aucun partage avec des réseaux sociaux, et une mesure d&apos;audience qui ne dépose aucun cookie :
        c&apos;est pourquoi aucun bandeau de consentement ne s&apos;affiche.
      </p>
      <section>
        <h2>Cookies déposés par Kairo</h2>
        <ul>
          <li>
            <b>Session</b> (<code>sb-…-auth-token</code>) — garde votre connexion ouverte. Déposé à la connexion,
            renouvelé tant que vous utilisez Kairo, supprimé à la déconnexion.
          </li>
          <li>
            <b>Connexion en cours</b> (<code>sb-…-auth-token-code-verifier</code>) — sécurise l&apos;aller-retour
            du lien de connexion ou de Google. Quelques minutes.
          </li>
          <li>
            <b>Espace affiché</b> (<code>kairo-space</code>) — retient l&apos;espace ouvert en dernier (Offres ou
            Réseau). Un an.
          </li>
          <li>
            <b>Provenance d&apos;une inscription par Google</b> (<code>kairo-attr</code>) — seulement si vous
            arrivez par un lien de campagne et choisissez « Continuer avec Google » : retient le nom de la
            campagne le temps de l&apos;aller-retour, puis il est effacé au retour. Une heure au plus. Il ne sert
            qu&apos;à compter les inscriptions par canal, sans vous suivre ailleurs.
          </li>
        </ul>
      </section>
      <section>
        <h2>Stockage dans le navigateur</h2>
        <p>
          Kairo garde aussi dans votre navigateur, sans les envoyer ailleurs, quelques préférences d&apos;affichage
          (filtres de l&apos;Inbox, espace ouvert). Elles disparaissent quand vous effacez les données du site.
        </p>
      </section>
      <section>
        <h2>Mesure d&apos;audience</h2>
        <p>
          Kairo compte ses visites, sur l&apos;application et sur {LANDING_HOST}, avec Vercel Web Analytics. Cet
          outil ne dépose aucun cookie et ne garde aucun identifiant au-delà de 24 heures : il ne produit que des
          statistiques anonymes et agrégées (pages vues, site de provenance, pays, région et ville, type
          d&apos;appareil, système et navigateur). Le détail est dans la{" "}
          <Link href={LEGAL_PATHS.privacy}>politique de confidentialité</Link>.
        </p>
      </section>
      <section>
        <h2>Services tiers</h2>
        <p>
          Deux étapes se déroulent sur le site d&apos;un tiers, qui y dépose ses propres cookies, nécessaires à
          la sécurité de l&apos;opération : la connexion « Continuer avec Google » (accounts.google.com) et le
          paiement du plan Pro (checkout.stripe.com, billing.stripe.com). Ils relèvent des politiques de Google
          et de Stripe.
        </p>
      </section>
      <section>
        <h2>Les refuser</h2>
        <p>
          Vous pouvez bloquer ou effacer les cookies dans les réglages de votre navigateur. Sans le cookie de
          session, la connexion à Kairo est impossible. Pour toute question :{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Le reste des traitements est décrit dans la{" "}
          <Link href={LEGAL_PATHS.privacy}>politique de confidentialité</Link>.
        </p>
      </section>
    </>
  );
}
