import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL, EDITOR, LEGAL_PATHS } from "@/lib/legal";

export const metadata: Metadata = { title: "Extension Kairo pour Chrome — confidentialité" };

/**
 * Politique de confidentialité de l'extension (fiche du Chrome Web Store : « Privacy policy URL »).
 * Chaque phrase décrit ce que fait le code de `extension/` : la modifier, c'est relire le code.
 */
export default function ExtensionPrivacyPage() {
  return (
    <>
      <h1>Extension Kairo pour Chrome : confidentialité</h1>
      <p className="legal-lede">
        L&apos;extension « Kairo — copilote de candidature » remplit, dans votre navigateur, le formulaire de
        candidature d&apos;une offre que vous suivez dans Kairo. Vous relisez, vous corrigez, et c&apos;est vous
        qui envoyez. Cette page dit ce que l&apos;extension lit, ce qu&apos;elle transmet, et ce qu&apos;elle ne
        fait jamais. Elle complète la <Link href={LEGAL_PATHS.privacy}>politique de confidentialité</Link> de Kairo.
      </p>
      <section>
        <h2>1. Qui est responsable</h2>
        <p>
          {EDITOR.brand}, l&apos;éditeur de Kairo (identité et coordonnées complètes dans les{" "}
          <Link href={LEGAL_PATHS.mentions}>mentions légales</Link>). Contact : <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </section>
      <section>
        <h2>2. Ce que l&apos;extension lit</h2>
        <ul>
          <li>
            <b>Le formulaire de candidature, et lui seul.</b> Sur les sites de candidature qu&apos;elle sait
            remplir, et sur un onglet où vous cliquez vous-même sur son icône, l&apos;extension relève les
            questions du formulaire : intitulés, type de champ, choix proposés, caractère obligatoire, et ce
            que vous avez déjà saisi dans ce formulaire.
          </li>
          <li>
            <b>Sur un site qu&apos;elle ne connaît pas</b>, elle ne lit et n&apos;écrit rien avant que vous
            ayez confirmé ce site dans son panneau, et n&apos;y remplit que votre identité, vos coordonnées,
            vos études, votre CV et vos liens. Elle n&apos;agit jamais sur LinkedIn ni sur Indeed.
          </li>
          <li>
            <b>La confirmation d&apos;envoi.</b> Après votre clic sur le bouton d&apos;envoi du site, elle
            constate que la page confirme la candidature, pour passer votre carte en « Candidaté » dans Kairo.
          </li>
        </ul>
        <p>
          L&apos;extension ne lit ni votre historique de navigation, ni vos autres onglets, ni vos mots de
          passe, ni vos cookies, ni le contenu des autres sites. Elle n&apos;a aucun accès permanent en dehors
          des sites de candidature déclarés et de Kairo.
        </p>
      </section>
      <section>
        <h2>3. Ce qu&apos;elle transmet, et à qui</h2>
        <ul>
          <li>
            <b>À Kairo uniquement</b> (app.kairocareer.app) : les questions relevées, le résultat de chaque
            écriture dans la page, vos corrections, et le constat de l&apos;envoi. Ces données rejoignent le
            dossier de la candidature dans votre compte ; elles servent à préparer vos réponses et à tenir
            votre suivi.
          </li>
          <li>
            <b>À l&apos;employeur</b> : rien n&apos;est envoyé par l&apos;extension. Elle écrit vos réponses
            dans le formulaire affiché ; l&apos;envoi est votre geste, sur le site de l&apos;employeur.
          </li>
          <li>
            <b>À une IA</b> : pour proposer une réponse à certaines questions à choix ou rédiger un brouillon,
            Kairo peut envoyer la question, ses choix et les éléments utiles de votre profil au modèle Claude
            d&apos;Anthropic, qui s&apos;engage à ne pas entraîner ses modèles sur ces données. Vos réponses sur
            le droit au travail, l&apos;identité, les questions démographiques facultatives, vos résultats
            scolaires et vos consentements ne sont jamais envoyées à une IA.
          </li>
        </ul>
        <p>
          Aucune donnée n&apos;est vendue, ni utilisée pour de la publicité, ni transmise à des tiers en
          dehors des sous-traitants listés dans la <Link href={LEGAL_PATHS.privacy}>politique de confidentialité</Link>.
          L&apos;usage des données reçues par l&apos;extension respecte les règles du Chrome Web Store sur les
          données des utilisateurs, y compris leurs exigences d&apos;usage limité (« Limited Use »).
        </p>
      </section>
      <section>
        <h2>4. Ce qui reste sur votre appareil</h2>
        <ul>
          <li>La session de l&apos;extension, créée quand vous la connectez à votre compte avec le code affiché dans Kairo.</li>
          <li>Le CV que vous choisissez dans son panneau : il reste dans Chrome et n&apos;est déposé que dans le formulaire que vous remplissez.</li>
          <li>
            Le CV et le relevé de notes enregistrés dans votre compte Kairo ne sont pas gardés sur l&apos;appareil :
            l&apos;extension les lit par un lien à durée courte au moment où un formulaire les demande, et les dépose
            dans ce formulaire seulement.
          </li>
          <li>
            Quel onglet sert quel remplissage du copilote : le numéro de l&apos;onglet, l&apos;identifiant du remplissage
            dans Kairo, l&apos;annonce visée et, pour un site d&apos;employeur, le site que vous avez autorisé ; la file
            « À envoyer » en cours ; et, au clic sur le bouton final, ce que le copilote avait écrit, champ par champ (des
            oui / non, jamais une réponse). Pour voir l&apos;envoi même si l&apos;extension a été mise à jour entre-temps.
            Effacé au redémarrage de Chrome (la marque du clic, dès que l&apos;envoi est vu).
          </li>
          <li>Vos préférences d&apos;affichage du panneau.</li>
        </ul>
        <p>Désinstaller l&apos;extension efface ces données.</p>
      </section>
      <section>
        <h2>5. Ce qu&apos;elle ne fait jamais</h2>
        <ul>
          <li>Envoyer une candidature à votre place : le bouton final reste le vôtre.</li>
          <li>Cocher une case de consentement sans la règle que vous avez écrite pour ce type de case dans Réglages.</li>
          <li>Contourner une protection anti-robot ou créer un compte sur le site d&apos;un employeur.</li>
          <li>Inventer un diplôme, une expérience ou une autorisation de travail : une question sans réponse dans votre profil vous est posée.</li>
        </ul>
      </section>
      <section>
        <h2>6. Autorisations demandées à Chrome</h2>
        <ul>
          <li><b>Panneau latéral</b> : afficher vos réponses à côté du formulaire.</li>
          <li><b>Stockage</b> : garder la session, le CV choisi sur l&apos;appareil, vos préférences, et quel onglet sert quel remplissage.</li>
          <li><b>Onglet actif et script</b> : agir sur l&apos;onglet où vous cliquez sur l&apos;icône, quand le formulaire est hébergé par l&apos;employeur.</li>
          <li><b>Sites de candidature déclarés et Kairo</b> : lire et remplir le formulaire, échanger avec votre compte.</li>
        </ul>
      </section>
      <section>
        <h2>7. Durées et droits</h2>
        <p>
          Les données transmises à Kairo suivent les durées de la{" "}
          <Link href={LEGAL_PATHS.privacy}>politique de confidentialité</Link> : elles sont effacées avec la
          candidature ou avec votre compte. Vous déconnectez l&apos;extension à tout moment depuis Réglages ›
          Copilote. Pour exercer vos droits d&apos;accès, de rectification, d&apos;effacement ou
          d&apos;opposition : <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </section>
    </>
  );
}
