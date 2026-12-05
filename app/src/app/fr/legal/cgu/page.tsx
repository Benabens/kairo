import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL, EDITOR, LEGAL_PATHS } from "@/lib/legal";

export const metadata: Metadata = { title: "Conditions d'utilisation" };

export default function CguPage() {
  return (
    <>
      <h1>Conditions d&apos;utilisation</h1>
      <p className="legal-lede">
        Ces conditions s&apos;appliquent à toute personne qui crée un compte Kairo. L&apos;accès au service est
        réservé aux abonnés de Kairo Pro, dont l&apos;abonnement relève en plus des{" "}
        <Link href={LEGAL_PATHS.cgv}>conditions générales de vente</Link>.
      </p>
      <section>
        <h2>1. Le service</h2>
        <p>
          Kairo rassemble des offres de stages, d&apos;emplois et de programmes publiées sur des sites tiers, les
          note à l&apos;aide de règles et d&apos;une intelligence artificielle, aide à suivre ses candidatures et
          son réseau, et prépare des dossiers de candidature. Il est édité par {EDITOR.brand} («
          l&apos;éditeur »), désigné dans les <Link href={LEGAL_PATHS.mentions}>mentions légales</Link>.
        </p>
      </section>
      <section>
        <h2>2. Compte</h2>
        <p>
          Le compte est personnel : une personne, une adresse e-mail. Il faut avoir au moins seize ans pour en
          créer un, et être majeur ou autorisé par son représentant légal pour souscrire le plan Pro. Vous gardez
          l&apos;accès à votre boîte e-mail et à votre compte Google sous votre contrôle : toute action faite
          depuis votre session est réputée venir de vous. Vous pouvez supprimer votre compte à tout moment en
          écrivant à <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </section>
      <section>
        <h2>3. Offres et notes produites par l&apos;IA</h2>
        <p>
          Les annonces viennent de sites tiers ; Kairo n&apos;en affiche qu&apos;un extrait et renvoie vers la page
          d&apos;origine, qui fait seule foi. Les notes, échéances, exigences et avis d&apos;éligibilité sont
          produits par des règles et par une IA : ils sont <b>indicatifs</b>, peuvent être incomplets ou erronés,
          et ne remplacent pas la lecture de l&apos;annonce. Kairo n&apos;est ni un employeur, ni un cabinet de
          recrutement, ni un intermédiaire de placement, et ne garantit ni un entretien ni un poste.
        </p>
      </section>
      <section>
        <h2>4. Candidater</h2>
        <p>
          La fonction Candidater prépare un dossier à partir de votre profil, puis remplit le formulaire de
          l&apos;employeur à votre place. Elle obéit à quatre règles :
        </p>
        <ul>
          <li>
            <b>Vous validez chaque envoi.</b> Aucune candidature ne part sans que vous ayez relu le dossier et
            confirmé l&apos;envoi, annonce par annonce.
          </li>
          <li>
            <b>Vous répondez de vos réponses.</b> Les informations du dossier (parcours, diplômes, droit au
            travail, disponibilités, réponses aux questions de l&apos;employeur) sont les vôtres : vous en
            garantissez l&apos;exactitude et vous en restez seul responsable vis-à-vis de l&apos;employeur, y
            compris quand une réponse a été proposée par l&apos;IA.
          </li>
          <li>
            <b>Les attestations ne sont jamais cochées pour vous.</b> Déclarations sur l&apos;honneur,
            consentements et attestations légales du formulaire restent à cocher par vous.
          </li>
          <li>
            <b>Kairo s&apos;arrête quand il ne sait pas.</b> Face à un contrôle anti-robot ou à une question
            inconnue, le remplissage s&apos;interrompt et vous rend la main.
          </li>
        </ul>
        <p>
          Vous utilisez Candidater pour postuler en votre nom, à des offres qui vous intéressent réellement. Les
          sites des employeurs ont leurs propres conditions : s&apos;ils refusent ou bloquent un envoi,
          l&apos;éditeur n&apos;en répond pas. Un envoi accepté par le formulaire ne garantit pas que la
          candidature sera lue.
        </p>
      </section>
      <section>
        <h2>5. Réseau et Capture</h2>
        <p>
          L&apos;espace Réseau vous sert à noter vos contacts professionnels et vos échanges. Vous y êtes
          responsable des informations que vous saisissez sur d&apos;autres personnes : n&apos;y mettez que des
          données obtenues loyalement, utiles à votre recherche, et rien de sensible (santé, opinions, vie
          privée). La Capture envoie le texte ou l&apos;image que vous collez à un modèle d&apos;IA pour en
          extraire un contact. Le détail figure dans la{" "}
          <Link href={LEGAL_PATHS.privacy}>politique de confidentialité</Link>.
        </p>
      </section>
      <section>
        <h2>6. Usages interdits</h2>
        <ul>
          <li>Candidater en masse, pour le compte d&apos;autrui, ou avec des informations fausses.</li>
          <li>Extraire le catalogue d&apos;offres par un robot, le revendre ou le republier.</li>
          <li>Partager un compte, contourner les quotas, créer plusieurs comptes pour cumuler les essais.</li>
          <li>Utiliser le Réseau pour de la prospection commerciale ou pour constituer un fichier de personnes.</li>
          <li>Chercher à accéder aux données d&apos;un autre compte ou à perturber le service.</li>
        </ul>
        <p>
          En cas de manquement grave, l&apos;éditeur peut suspendre le compte après vous avoir écrit, ou sans
          délai si la sécurité du service ou les droits d&apos;un tiers sont en jeu. Un abonnement en cours est
          alors remboursé pour la période non utilisée, sauf fraude.
        </p>
      </section>
      <section>
        <h2>7. Vos contenus</h2>
        <p>
          Votre CV, vos notes, vos dossiers et vos contacts restent les vôtres. Vous donnez à l&apos;éditeur le
          seul droit de les héberger et de les traiter pour vous fournir le service. Ils ne sont ni vendus, ni
          montrés à d&apos;autres utilisateurs, ni utilisés pour entraîner un modèle d&apos;IA.
        </p>
      </section>
      <section>
        <h2>8. Disponibilité et évolution</h2>
        <p>
          L&apos;éditeur fait de son mieux pour que Kairo soit disponible, sans engagement de continuité : des
          interruptions sont possibles pour maintenance ou du fait d&apos;un prestataire. Les fonctions peuvent
          évoluer. Toute modification importante de ces conditions est annoncée par e-mail ou dans
          l&apos;application au moins quinze jours avant son entrée en vigueur ; vous pouvez alors fermer votre
          compte si elle ne vous convient pas.
        </p>
      </section>
      <section>
        <h2>9. Responsabilité</h2>
        <p>
          L&apos;éditeur répond des dommages directs causés par sa faute. Il ne répond pas du contenu des
          annonces, des décisions des employeurs, ni des conséquences d&apos;une information inexacte fournie par
          l&apos;utilisateur. Pour un utilisateur professionnel, sa responsabilité est limitée au montant payé au
          cours des douze derniers mois. Rien ici ne limite les droits que la loi garantit au consommateur.
        </p>
      </section>
      <section>
        <h2>10. Droit applicable</h2>
        <p>
          Ces conditions sont soumises au droit français, sous réserve des règles impératives du pays de
          résidence du consommateur. Réclamations, médiation et tribunaux compétents : voir les{" "}
          <Link href={LEGAL_PATHS.cgv}>conditions générales de vente</Link>, article 10.
        </p>
      </section>
    </>
  );
}
