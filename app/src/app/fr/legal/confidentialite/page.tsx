import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL, EDITOR, LANDING_HOST, LEGAL_PATHS, SUBPROCESSORS } from "@/lib/legal";
import { MCP_PAGE_URL_FR } from "@/lib/mcp/page";

export const metadata: Metadata = { title: "Politique de confidentialité" };

export default function ConfidentialitePage() {
  return (
    <>
      <h1>Politique de confidentialité</h1>
      <p className="legal-lede">
        Quelles données Kairo traite, pourquoi, avec qui, combien de temps, et comment exercer vos droits. Cette
        politique applique le Règlement général sur la protection des données (RGPD), la loi Informatique et
        Libertés et, pour les personnes en Suisse, la loi fédérale sur la protection des données (nLPD).
      </p>
      <section>
        <h2>1. Responsable du traitement</h2>
        <p>
          {EDITOR.brand}, l&apos;éditeur de Kairo (identité et coordonnées complètes dans les{" "}
          <Link href={LEGAL_PATHS.mentions}>mentions légales</Link>). Toute demande :{" "}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. L&apos;éditeur n&apos;a pas désigné de délégué à
          la protection des données, sa taille ne l&apos;y obligeant pas.
        </p>
      </section>
      <section>
        <h2>2. Données traitées, finalités et bases légales</h2>
        <ul>
          <li>
            <b>Compte</b> — adresse e-mail, identifiant Google si vous l&apos;utilisez, dates de connexion. Pour
            vous identifier et sécuriser l&apos;accès. Base : exécution du contrat. Et, si vous l&apos;avez
            demandé à l&apos;accueil ou dans Réglages, pour vous envoyer l&apos;e-mail du jour (base : votre
            consentement, retirable à tout moment dans Réglages).
          </li>
          <li>
            <b>Profil de recherche</b> — intitulés visés, mots-clés, lieux, entreprises visées (rêve ou
            cible), niveau d&apos;études, dates, réglages d&apos;alerte. Pour trier et noter les offres.
            Base : exécution du contrat.
          </li>
          <li>
            <b>Candidatures et suivi</b> — offres suivies, statuts, notes personnelles, relances, événements.
            Base : exécution du contrat.
          </li>
          <li>
            <b>Profil candidat et dossiers</b> — CV, coordonnées, parcours, réponses aux questions des
            employeurs, captures d&apos;écran du formulaire rempli. Pour préparer la candidature et, après
            votre validation, la transmettre à l&apos;employeur que vous avez choisi. Base : exécution du contrat.
          </li>
          <li>
            <b>Extension Kairo pour Chrome</b> — si vous l&apos;installez, elle relève les questions du
            formulaire de candidature que vous remplissez et y écrit vos réponses ; le détail est dans la{" "}
            <Link href={LEGAL_PATHS.extension}>page de l&apos;extension</Link>. Base : exécution du contrat.
          </li>
          <li>
            <b>Réponses sensibles d&apos;un dossier</b> — certaines annonces posent des questions facultatives
            (handicap, origine, genre, statut d&apos;ancien combattant). Vous seul décidez d&apos;y répondre ;
            la réponse n&apos;est transmise qu&apos;à l&apos;employeur concerné, n&apos;est jamais envoyée à
            une IA et n&apos;apparaît dans aucun journal. Base : votre consentement explicite, que vous retirez
            en effaçant la réponse.
          </li>
          <li>
            <b>Réseau</b> — les contacts et échanges que vous enregistrez (voir l&apos;article 3).
          </li>
          <li>
            <b>Entretiens et entraînement</b> — vos entretiens (entreprise, date, questions, vos réponses, les
            captures que vous ajoutez et, si vous en importez une, la transcription d&apos;un entretien : ce que vous et
            vos interlocuteurs y avez dit, sans leur nom ajouté par Kairo, jamais le son), les notes de vos séances d&apos;entraînement (de 1 à 4, la date, le retour
            écrit par vous ou par l&apos;assistant que vous avez connecté) et ce que vous ajoutez à la préparation
            d&apos;une entreprise, avec sa source, et vos cours (ce que vous écrivez sur chaque sujet, dans Kairo, avec
            l&apos;assistant connecté, ou repris de vos propres notes si vous lancez vous-même leur synchronisation). Pour vous entraîner et décider quand une question revient ; Kairo
            n&apos;appelle aucune IA pour noter ; il en appelle une pour écrire la réponse de référence d&apos;une question,
            quand vous la demandez. Enregistrer ou transcrire un échange demande l&apos;accord des personnes présentes : c&apos;est
            à vous de l&apos;obtenir. Base : exécution du contrat.
          </li>
          <li>
            <b>Veille compétences</b> — les posts que vous gardez : votre résumé, les compétences qu&apos;ils citent,
            leur lien, leur date et le nom de leur auteur tel qu&apos;il est publié ; pour une cible, le rôle visé, les
            priorités, les projets à faire, les sources citées, vos notes et, si vous l&apos;ajoutez, la capture du post
            (image gardée dans un espace privé de votre compte, montrée par un lien qui expire au bout d&apos;une heure). Pour
            repérer les compétences recherchées ; vous retirez une fiche ou sa capture à tout moment. Base : exécution du
            contrat.
          </li>
          <li>
            <b>Suivi des e-mails de recruteurs</b> — si vous faites suivre vos e-mails de recruteurs à votre
            adresse de suivi : pour chaque e-mail qui concerne une de vos candidatures, le domaine de
            l&apos;expéditeur, l&apos;objet, la date, la phrase qui justifie sa lecture (300 caractères au plus)
            et ce que Kairo en a fait. Le reste de l&apos;e-mail et l&apos;adresse de l&apos;expéditeur ne sont
            jamais gardés. Un e-mail qui peut annoncer une candidature absente de Kairo (accusé de
            réception, refus, test, entretien) est lu pour la retrouver : Kairo garde alors aussi le nom de
            l&apos;employeur et l&apos;intitulé du poste tels qu&apos;écrits dans l&apos;e-mail, et ajoute la
            candidature à votre Pipeline, ou vous la propose. Un e-mail qui ne parle d&apos;aucune
            candidature n&apos;est pas gardé. L&apos;objet ou la phrase citée peuvent nommer un recruteur.
            Pour mettre vos candidatures à jour et retrouver celles que vous n&apos;avez pas saisies.
            Base : exécution du contrat, pour une fonction que vous activez et pouvez arrêter à tout moment.
          </li>
          <li id="gmail">
            <b>Boîte Gmail connectée</b> — si vous connectez Gmail : un accès en <b>lecture seule</b> à votre
            boîte (autorisation Google « gmail.readonly », rien d&apos;autre), par un jeton chiffré
            (AES-256-GCM) avec une clé gardée hors de la base, jamais transmis à votre navigateur ;
            l&apos;adresse de la boîte ; où en est la relecture des mois passés (des dates et des nombres).
            Kairo n&apos;ouvre que les e-mails qui peuvent concerner une candidature (plateformes de
            recrutement, domaines de vos employeurs, objets qui parlent d&apos;une candidature) et n&apos;en
            garde que ce que dit le point précédent, jamais le corps ; il n&apos;écrit, n&apos;envoie ni ne
            supprime rien dans votre boîte. « Déconnecter » retire l&apos;accès chez Google et efface le
            jeton ; vous pouvez aussi le retirer depuis votre compte Google. Base : exécution du contrat,
            pour une fonction que vous activez et pouvez arrêter à tout moment.
          </li>
          <li>
            <b>Mon CV</b> — les lignes de votre CV (jamais l&apos;en-tête ni vos coordonnées), ce que vous écrivez
            pour les préparer, les propositions du modèle et vos préparations d&apos;entretien. Pour vous préparer
            aux entretiens. Le PDF est lu dans votre navigateur ; seules les lignes que vous validez sont
            enregistrées. Pour une proposition, l&apos;IA lit ces lignes, ce que vous avez écrit pour la
            ligne et le parcours de votre profil candidat, jamais vos notes ni vos coordonnées. Pour adapter
            votre CV à une offre : une copie des lignes de votre CV, ce que l&apos;IA y relève contre cette
            offre, vos décisions, et l&apos;en-tête du PDF (le nom et les coordonnées que vous y écrivez), qui ne
            sert qu&apos;au PDF et n&apos;est jamais envoyé à l&apos;IA ; le PDF est rangé dans un espace privé de
            votre compte, pour votre candidature à cette offre. La discussion d&apos;une
            ligne : ce que vous écrivez ou dictez à son sujet, ce que vous y ajoutez depuis votre assistant par le
            connecteur Kairo, et la fiche que l&apos;IA en tire (chaque élément renvoie à ce que vous avez dit) ;
            seul le texte nous parvient : la dictée est faite par votre navigateur, sur votre appareil quand il
            le permet, sinon par son service de reconnaissance vocale (Google pour Chrome, Apple pour Safari),
            ce que la page vous dit avant la première dictée. Pour relire votre CV contre vos cibles (sans
            offre) : votre intitulé recherché, vos mots-clés et vos entreprises cibles, et, si vous appliquez
            les corrections, une trace de vos lignes avant et après, pour pouvoir revenir en arrière. Base :
            exécution du contrat.
          </li>
          <li>
            <b>Études</b> — l&apos;école où vous êtes inscrit, son pays, vos nationalités et votre année
            d&apos;études, si vous les renseignez (Réglages › Études). Pour vous dire à quels programmes de
            recherche vous pouvez postuler et les classer en conséquence, par un calcul sans IA. Seuls votre école,
            votre niveau et votre année d&apos;études partent à un modèle, et seulement pour un brouillon « Écrire à un
            labo » (ci-dessous) ; vos nationalités et le pays jamais. Elles n&apos;apparaissent dans aucun
            journal. Base : exécution du contrat, pour une fonction facultative.
          </li>
          <li>
            <b>Écrire à un labo</b> — les responsables de labo que vous ajoutez (nom, établissement, page, et
            leur e-mail et identifiant ORCID ou OpenAlex si vous les donnez), leurs publications publiques, la
            période que vous demandez et les brouillons écrits pour vous. Pour vous aider à écrire une première
            prise de contact. Kairo ne cherche jamais un nom lui-même et n&apos;envoie rien : vous copiez le
            brouillon. Les publications sont lues dans OpenAlex (données ouvertes, OurResearch) avec le seul
            identifiant du responsable ; rien de vous n&apos;y est envoyé. Pour un brouillon, l&apos;IA lit les
            publications choisies, le nom du responsable (pour l&apos;adresser), la période, votre école, votre
            niveau et votre année d&apos;études, et les faits des lignes validées de votre CV, jamais vos
            coordonnées ni celles du responsable. Bases : exécution du contrat (fonction
            facultative) ; pour les données professionnelles publiques du responsable, intérêt légitime de
            votre démarche.
          </li>
          <li>
            <b>Usage de l&apos;IA et facturation</b> — nombre de requêtes, coût estimé, plan, identifiants de
            client et d&apos;abonnement Stripe, preuve de votre acceptation des conditions. Pour appliquer les
            quotas, facturer et tenir la comptabilité. Bases : exécution du contrat, obligation légale, intérêt
            légitime (prévention des abus).
          </li>
          <li>
            <b>Mesure d&apos;audience</b> — pages vues, site de provenance, pays, région et ville, type
            d&apos;appareil, système et navigateur, en statistiques anonymes et agrégées, sans cookie ni identifiant
            persistant (Vercel Web Analytics, sur l&apos;application et sur {LANDING_HOST}). Pour savoir quelles pages
            servent et d&apos;où viennent les visites. Base : intérêt légitime.
          </li>
          <li>
            <b>Journaux techniques</b> — adresse IP, navigateur, erreurs. Pour la sécurité et le diagnostic.
            Base : intérêt légitime.
          </li>
          <li>
            <b>Provenance de l&apos;inscription</b> — si vous arrivez par un lien de campagne, son nom
            (par exemple « linkedin » ou « invite »), gardé une fois avec votre compte. Pour savoir quels canaux
            font connaître Kairo, en chiffres agrégés seulement. Ni adresse, ni page visitée, ni texte libre.
            Base : intérêt légitime. Effacée avec votre compte.
          </li>
        </ul>
        <p>
          Les offres affichées sont des annonces publiques collectées sur leurs sites d&apos;origine ; elles
          peuvent mentionner le nom d&apos;un recruteur, repris tel que publié. Kairo ne procède à aucune
          prospection, ne vend aucune donnée et n&apos;établit aucun profil publicitaire.
        </p>
        <p>
          La page Entreprises affiche l&apos;icône publique du site d&apos;un employeur quand Kairo connaît ce
          site par son annonce : votre navigateur la demande directement à ce site, sans lui dire d&apos;où vient
          la demande ; ce site voit alors votre adresse IP, comme lorsque vous ouvrez l&apos;annonce. Rien
          n&apos;est copié ni gardé par Kairo.
        </p>
      </section>
      <section>
        <h2>3. Les contacts que vous enregistrez dans le Réseau</h2>
        <p>
          Le Réseau contient des données sur d&apos;autres personnes : nom, poste, organisation, coordonnées
          professionnelles, liens entre contacts, notes sur vos échanges. Elles viennent de vous : par saisie, par
          la Capture d&apos;un texte, ou par l&apos;import de vos propres exports (votre fichier de relations
          LinkedIn, vos contacts Google ou une vCard).
        </p>
        <ul>
          <li>
            <b>Rôles.</b> Vous décidez de ce que vous enregistrez et pourquoi : pour un usage strictement
            personnel de votre carnet d&apos;adresses, la loi ne vous impose pas de formalité. L&apos;éditeur
            héberge ces données pour votre compte et n&apos;en fait aucun usage propre.
          </li>
          <li>
            <b>Base légale.</b> Intérêt légitime : tenir un carnet de contacts professionnels pour sa recherche
            de stage ou d&apos;emploi, avec des données limitées à la sphère professionnelle.
          </li>
          <li>
            <b>Cloisonnement.</b> Vos contacts ne sont visibles que de vous. Ils ne sont jamais rapprochés des
            contacts d&apos;un autre utilisateur, ni utilisés pour contacter ces personnes à votre place.
          </li>
          <li>
            <b>Capture.</b> Le texte collé est envoyé au modèle Claude d&apos;Anthropic pour en extraire le
            contact. Kairo ne le garde que le temps de cette lecture, quinze minutes au plus, puis
            l&apos;efface.
          </li>
          <li>
            <b>Dictée.</b> Si vous dictez une note au lieu de la taper, c&apos;est la reconnaissance vocale de
            votre navigateur qui transcrit votre voix (dans Chrome, par le service de Google ; dans Safari,
            par celui d&apos;Apple). Kairo ne reçoit jamais le son, seulement le texte que vous envoyez.
          </li>
          <li>
            <b>Import de vos contacts (carnet).</b> Le fichier est lu dans votre navigateur ; Kairo n&apos;en
            garde que le nom, l&apos;entreprise, le poste, la date de mise en relation, l&apos;adresse du profil
            LinkedIn et l&apos;e-mail — jamais un téléphone, une adresse postale, un anniversaire ou une note.
            Ces personnes ne servent qu&apos;à vous montrer, à vous seul, qui peut vous ouvrir une porte dans une
            entreprise (« Chemins ») ; elles ne sont envoyées à aucun modèle d&apos;IA, et Kairo ne lit jamais
            LinkedIn lui-même. Vous effacez un carnet entier depuis Réseau › Chemins ; « Ignorer » écarte une
            personne de vos chemins et s&apos;en souvient au prochain import.
          </li>
          <li>
            <b>Rien de deviné.</b> Kairo ne déduit d&apos;un nom ou d&apos;un indice ni un lien entre deux
            personnes, ni une appartenance (communauté, origine, religion ou toute autre donnée sensible) : seuls
            comptent les liens et les groupes que vous avez posés vous-même.
          </li>
          <li>
            <b>Durée.</b> Tant que vous gardez le contact ou le carnet ; tout est effacé avec votre compte.
          </li>
          <li>
            <b>Droits des personnes enregistrées.</b> Si vous pensez figurer dans le Réseau d&apos;un
            utilisateur, écrivez à <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> : l&apos;éditeur vous
            indique si c&apos;est le cas, transmet votre demande à l&apos;utilisateur et, sur votre demande,
            efface ou corrige ces données sous un mois.
          </li>
        </ul>
      </section>
      <section>
        <h2>4. Intelligence artificielle</h2>
        <p>
          La notation, l&apos;extraction des échéances et des exigences, la préparation des dossiers, la
          lecture des notes de la Capture, celle d&apos;un bilan collé dans la page Échéances, celle des
          e-mails de recruteurs, les propositions et la discussion de « Mon CV », la relecture de votre CV contre une offre ou contre vos cibles et les
          brouillons « Écrire à un labo » passent par le modèle Claude
          d&apos;Anthropic. Seuls les éléments nécessaires à la tâche sont envoyés. Un bilan collé n&apos;est
          gardé que le temps de sa lecture, quinze minutes au plus, puis effacé : seules les échéances que
          vous validez sont enregistrées, avec la phrase du bilan qui les dit. Ces prestataires
          s&apos;engagent contractuellement à ne pas entraîner leurs modèles sur ces données. Aucune décision
          produisant un effet juridique n&apos;est prise automatiquement : une note classe des offres pour
          vous, c&apos;est vous qui décidez de postuler. Un e-mail de recruteur ne change le statut d&apos;une
          candidature, ou n&apos;en ajoute une à votre Pipeline, que si sa lecture est sûre (phrase, employeur
          et intitulé retrouvés mot pour mot, expéditeur authentifié, employeur prouvé) ; ce changement est
          affiché dans le Courrier et vous l&apos;annulez d&apos;un clic. Kairo ne répond jamais
          à un e-mail et ne suit aucun lien qu&apos;il contient.
        </p>
        <p id="assistant-connecte">
          <b>Assistant connecté (serveur MCP).</b> Si vous connectez Kairo à un assistant (Claude, ChatGPT,
          un éditeur de code… voir <a href={MCP_PAGE_URL_FR}>Kairo dans ton assistant</a>), cet assistant lit, à votre demande et dans
          votre conversation, les données de votre compte dont il a besoin : offres, candidatures,
          échéances, Réseau, Mon CV. Ce que vous lui confiez relève alors des conditions de l&apos;assistant
          que vous avez choisi, pas de Kairo. Par défaut, il n&apos;écrit rien sans votre confirmation ; vous
          pouvez l&apos;en dispenser dans Réglages › Applications connectées. Il ne reçoit jamais
          vos coordonnées imprimées sur le CV ni vos réponses aux questions sensibles des formulaires.
          Pour pouvoir annuler une modification faite depuis l&apos;assistant, Kairo garde l&apos;état
          d&apos;avant pendant sept jours. Vous retirez l&apos;accès à tout moment dans Réglages › Applications
          connectées.
        </p>
        <p id="google-limited-use">
          L&apos;utilisation et le transfert à toute autre application des informations reçues des API
          Google par Kairo respectent la{" "}
          <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">
            Politique relative aux données utilisateur des services d&apos;API Google
          </a>
          , y compris les exigences d&apos;utilisation limitée (Limited Use). Les données de votre boîte
          Gmail ne servent qu&apos;à mettre à jour et retrouver vos candidatures dans Kairo ; elles ne sont
          transmises qu&apos;au modèle qui lit un e-mail pour cette tâche ; elles ne sont ni vendues, ni
          utilisées pour de la publicité, ni pour entraîner un modèle d&apos;IA ; personne ne les lit, sauf
          avec votre accord explicite, pour la sécurité ou si la loi l&apos;exige.
        </p>
      </section>
      <section>
        <h2>5. Destinataires et sous-traitants</h2>
        <p>
          Vos données ne sont accessibles qu&apos;à vous, à l&apos;éditeur pour l&apos;assistance et la sécurité,
          aux employeurs auxquels vous décidez d&apos;envoyer une candidature, et aux prestataires suivants, liés
          par un contrat de sous-traitance :
        </p>
        <ul>
          {SUBPROCESSORS.map((s) => (
            <li key={s.name}>
              <b>{s.name}</b> — {s.role}. Données : {s.data}. Lieu : {s.location}.
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2>6. Transferts hors de l&apos;Union européenne et de la Suisse</h2>
        <p>
          La base de données est hébergée en Irlande. Certains prestataires sont établis aux États-Unis : les
          transferts reposent sur la décision d&apos;adéquation du Data Privacy Framework quand le prestataire
          y adhère, et sur les clauses contractuelles types de la Commission européenne, reconnues par le
          Préposé fédéral suisse, dans les autres cas. Vous pouvez en demander une copie à l&apos;adresse de
          contact.
        </p>
      </section>
      <section>
        <h2>7. Durées de conservation</h2>
        <ul>
          <li>Compte, profil, candidatures, dossiers, Réseau, entretiens, entraînement, veille : tant que le compte existe, puis effacement sous trente jours après sa suppression.</li>
          <li>Captures d&apos;écran des formulaires remplis : quatre-vingt-dix jours.</li>
          <li>Compte inactif depuis deux ans : effacement après un e-mail d&apos;avertissement resté sans réponse pendant trente jours.</li>
          <li>Factures et pièces comptables : dix ans (obligation légale).</li>
          <li>Journaux techniques : quatre-vingt-dix jours au plus.</li>
          <li>Journal du courrier (domaine, objet, date, phrase citée) : quatre cents jours au plus, ou
            jusqu&apos;à ce que vous effaciez la ligne ; e-mails reçus à votre adresse de suivi et pas encore
            lus : sept jours au plus dans la file de Kairo.</li>
          <li>Accès à votre boîte Gmail (jeton chiffré, adresse de la boîte) : jusqu&apos;à ce que vous
            déconnectiez Gmail ou supprimiez votre compte.</li>
          <li>Offres collectées : tant qu&apos;elles sont utiles au service.</li>
        </ul>
      </section>
      <section>
        <h2>8. Vos droits</h2>
        <p>
          Vous pouvez accéder à vos données, les faire rectifier ou effacer, en limiter le traitement, vous y
          opposer, les récupérer dans un format réutilisable, retirer un consentement et donner des directives
          sur leur sort après votre décès. Écrivez à <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>{" "}
          depuis l&apos;adresse du compte : réponse sous un mois, sans frais.
        </p>
        <p>
          Sans attendre de réponse, « Exporter mes données » (Réglages › Compte &amp; abonnement) télécharge,
          abonné ou non, un fichier JSON des données de votre compte — candidatures, profil, Mon CV, Entretiens
          et entraînement, Courrier, Leviers, Réseau, labos, notes des offres, journaux des calculs faits pour
          vous — et un lien vers chacun de vos fichiers déposés. Le fichier dit aussi ce qui n&apos;y figure
          pas et pourquoi : les secrets de connexion (jetons, empreintes), quelques compteurs internes et vos
          réponses sensibles, gardées chiffrées, que nous vous transmettons sur demande écrite à l&apos;adresse
          ci-dessus. Trois exports par jour au plus.
        </p>
        <p>
          Vous pouvez aussi saisir l&apos;autorité de contrôle : en France la CNIL (
          <a href="https://www.cnil.fr">cnil.fr</a>), en Suisse le Préposé fédéral à la protection des données et
          à la transparence (<a href="https://www.edoeb.admin.ch">edoeb.admin.ch</a>), ou celle de votre pays de
          résidence.
        </p>
      </section>
      <section>
        <h2>9. Sécurité</h2>
        <p>
          Connexion chiffrée (HTTPS), cloisonnement des données par compte dans la base, connexion sans mot de
          passe, secrets hors du code, accès de l&apos;éditeur limité au nécessaire. En cas de violation de
          données présentant un risque pour vous, l&apos;éditeur prévient l&apos;autorité compétente sous
          soixante-douze heures et vous en informe.
        </p>
      </section>
      <section>
        <h2>10. Cookies, mineurs, mises à jour</h2>
        <p>
          Kairo n&apos;utilise que des cookies nécessaires à son fonctionnement, et la mesure d&apos;audience
          n&apos;en dépose aucun : voir la{" "}
          <Link href={LEGAL_PATHS.cookies}>page cookies</Link>. Le service s&apos;adresse à des personnes d&apos;au
          moins seize ans. Toute modification importante de cette politique est annoncée par e-mail ou dans
          l&apos;application avant son entrée en vigueur.
        </p>
      </section>
    </>
  );
}
