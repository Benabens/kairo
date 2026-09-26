import type { Metadata } from "next";
import { Todo } from "@/components/legal/todo";
import { CONTACT_EMAIL, PUBLISHER } from "@/lib/legal";

export const metadata: Metadata = { title: "Politique de confidentialité" };

export default function ConfidentialitePage() {
  return (
    <>
      <h1>Politique de confidentialité</h1>
      <p className="legal-lede">
        Cette politique décrit les données que Kairo traite, pourquoi, avec qui, et vos droits. Elle respecte le
        Règlement général sur la protection des données (RGPD) et la loi fédérale suisse sur la protection des
        données (nLPD). Responsable du traitement : {PUBLISHER}, <Todo k="dpo" /> — contact :{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
      <section>
        <h2>1. Données traitées</h2>
        <ul>
          <li><b>Compte</b> : adresse email, identifiant de session (Google ou lien par email), horodatages de connexion.</li>
          <li><b>Profil</b> : intitulé recherché, mots-clés, localisations, réglages d&apos;alerte.</li>
          <li><b>Candidatures</b> : offres suivies, statuts, notes, relances ; pour la préparation d&apos;une candidature : CV et
            réponses fournies par vous, envoyées au formulaire de l&apos;employeur uniquement après votre validation.</li>
          <li><b>Offres</b> : annonces publiques collectées sur les sites d&apos;origine (titre, société, lieu, extrait, lien).</li>
          <li><b>Usage IA et facturation</b> : volume de requêtes et coût estimé par mois, identifiants Stripe (jamais de
            numéro de carte).</li>
        </ul>
      </section>
      <section>
        <h2>2. Finalités et bases légales</h2>
        <ul>
          <li>Fournir le service (exécution du contrat) : compte, profil, notation et suivi des offres, candidatures.</li>
          <li>Facturer le plan Pro (exécution du contrat, obligations comptables).</li>
          <li>Appliquer les quotas et prévenir les abus (intérêt légitime).</li>
          <li>Répondre à vos demandes (intérêt légitime, obligations légales).</li>
        </ul>
      </section>
      <section>
        <h2>3. Sous-traitants et transferts</h2>
        <ul>
          <li><b>Supabase</b> — base de données et authentification, hébergée sur AWS en région eu-west-1 (Irlande).</li>
          <li><b>Vercel</b> — hébergement de l&apos;application (États-Unis, clauses contractuelles types).</li>
          <li><b>Stripe</b> — paiement du plan Pro ; Stripe traite vos données de carte selon sa propre politique.</li>
          <li><b>Anthropic</b> — modèle d&apos;IA pour les utilisateurs Pro : les textes des offres et les éléments de
            profil nécessaires à la notation sont envoyés au modèle ; selon les conditions commerciales d&apos;Anthropic,
            ces données ne servent pas à entraîner ses modèles.</li>
        </ul>
      </section>
      <section>
        <h2>4. Durées de conservation</h2>
        <p>
          Données de compte et de candidatures : tant que le compte existe, puis suppression sous trente jours après sa
          clôture. Données de facturation : dix ans (obligations comptables). Journaux techniques : quatre-vingt-dix jours.
          Offres collectées : tant qu&apos;elles sont utiles au service.
        </p>
      </section>
      <section>
        <h2>5. Vos droits</h2>
        <p>
          Accès, rectification, effacement, limitation, opposition et portabilité de vos données : écrivez à{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Réponse sous un mois. Vous pouvez aussi saisir
          l&apos;autorité de contrôle compétente (CNIL en France, PFPDT en Suisse).
        </p>
      </section>
      <section>
        <h2>6. Cookies</h2>
        <p>
          Kairo n&apos;utilise que des cookies de session strictement nécessaires (connexion, préférence d&apos;espace).
          Aucun traceur publicitaire, aucune mesure d&apos;audience tierce.
        </p>
      </section>
      <section>
        <h2>7. Sécurité</h2>
        <p>
          Accès chiffré (HTTPS), isolation des données par utilisateur en base, secrets hors du code. Signalez tout
          incident à l&apos;adresse de contact.
        </p>
      </section>
    </>
  );
}
