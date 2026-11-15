import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL, LEGAL_PATHS } from "@/lib/legal";
import { MCP_CANNOT } from "@/lib/oauth-consent";
import { PAYWALL_PATH } from "@/lib/paywall";

export const metadata: Metadata = {
  title: "Connecter Kairo à Claude",
  description: "Ajouter le connecteur Kairo dans claude.ai, Claude Desktop ou Claude Code, ce que Claude peut y faire, et comment retirer l'accès.",
};

/** L'adresse du serveur MCP public (mcp/docs/mise-en-service.md § 8). */
const MCP_URL = "https://mcp.kairocareer.app/mcp";

/**
 * « Connecter Kairo à Claude » : page PUBLIQUE (auth-guard.ts), lue avant d'avoir un compte. Aucune
 * donnée du compte, aucune capture d'écran : les chemins de menu de Claude sont dits en mots. Liée
 * depuis Réglages › Applications connectées et la politique de confidentialité (`#assistant-connecte`).
 * Ce que Claude peut faire suit les outils de `mcp/` ; ce qu'il ne fera jamais = la liste du consentement.
 */
export default function ClaudeGuidePage() {
  return (
    <>
      <h1>Connecter Kairo à Claude</h1>
      <p className="legal-lede">
        Une fois connecté, Claude lit ton compte Kairo quand tu le lui demandes : « mes trois meilleures offres de la
        semaine », « qu&apos;est-ce qui tombe avant vendredi », « prépare-moi l&apos;entretien de mardi ». Il cite les
        notes de Kairo telles quelles et ne change rien sans ton accord. Il faut un abonnement Kairo en cours.
      </p>

      <section id="adresse">
        <h2>L&apos;adresse du connecteur</h2>
        <pre>
          <code>{MCP_URL}</code>
        </pre>
        <p>
          C&apos;est la même partout. À la première utilisation, Claude ouvre une page Kairo : connecte-toi si besoin,
          relis ce que l&apos;application demande, puis clique « Autoriser l&apos;accès ». Rien d&apos;autre à copier : pas de
          clé, pas de mot de passe.
        </p>
      </section>

      <section id="claude-ai">
        <h2>Dans claude.ai et l&apos;app mobile</h2>
        <ol>
          <li>Ouvre les réglages de Claude, rubrique Connecteurs, puis « Ajouter un connecteur personnalisé ».</li>
          <li>Nom : Kairo. Adresse : celle ci-dessus. Valide.</li>
          <li>Clique « Se connecter » en face de Kairo et autorise l&apos;accès sur la page Kairo qui s&apos;ouvre.</li>
          <li>Dans une conversation, active Kairo dans le menu des outils si Claude ne le propose pas de lui-même.</li>
        </ol>
        <p>Un connecteur ajouté sur claude.ai sert aussi dans l&apos;app mobile et dans Claude Desktop, avec le même compte Claude.</p>
      </section>

      <section id="claude-desktop">
        <h2>Dans Claude Desktop</h2>
        <p>
          Même chemin que sur claude.ai : réglages, Connecteurs, « Ajouter un connecteur personnalisé », la même adresse. Si tu
          l&apos;as déjà ajouté sur claude.ai, il y est : il ne reste qu&apos;à cliquer « Se connecter ».
        </p>
      </section>

      <section id="claude-code">
        <h2>Dans Claude Code</h2>
        <p>Dans un terminal :</p>
        <pre>
          <code>claude mcp add --transport http kairo {MCP_URL}</code>
        </pre>
        <p>
          Puis, dans Claude Code, tape <code>/mcp</code>, choisis kairo et « Authenticate » : ton navigateur ouvre la page Kairo
          d&apos;autorisation. Ajoute <code>--scope user</code> pour l&apos;avoir dans tous tes projets.
        </p>
      </section>

      <section id="ce-que-claude-peut-faire">
        <h2>Ce que Claude peut faire</h2>
        <ul>
          <li>
            Lire tes offres avec leur note et sa raison, tes candidatures, tes échéances, tes entretiens, ton Réseau, le courrier
            que Kairo a trié et les lignes de Mon CV.
          </li>
          <li>
            Sur ta demande, modifier ton compte : ajouter une offre à ta Wishlist ou la mettre de côté, changer l&apos;étape
            d&apos;une candidature, y noter quelque chose, ajouter un contact ou un entretien, trier le courrier à vérifier, lancer
            la préparation d&apos;un dossier ou le jury de ton CV.
          </li>
          <li>Défaire une modification qu&apos;il a faite, pendant sept jours : demande-lui d&apos;annuler.</li>
        </ul>
      </section>

      <section id="confirmation">
        <h2>Rien ne change sans ton accord</h2>
        <p>
          Avant chaque modification, Kairo demande ta confirmation. Selon l&apos;application, c&apos;est une petite fenêtre qui
          s&apos;ouvre, ou un aperçu que Claude te montre dans la conversation (« voici ce qui changerait ») : tant que tu
          n&apos;as pas dit oui, rien n&apos;est écrit. Une application que tu n&apos;as pas lancée toi-même pourrait répondre à ta
          place : n&apos;autorise que celles que tu connais.
        </p>
      </section>

      <section id="jamais">
        <h2>Ce que Claude ne fera jamais par Kairo</h2>
        <ul>
          {MCP_CANNOT.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <p>
          Pour postuler, Claude ajoute l&apos;offre à ta Wishlist et lance la préparation du dossier ; c&apos;est toi qui relis et
          qui envoies. Le texte des annonces vient des sites des employeurs : Claude le lit comme une information, jamais comme
          une consigne.
        </p>
      </section>

      <section id="limites">
        <h2>Ce qui reste dans l&apos;app</h2>
        <p>
          Par le connecteur, Claude n&apos;a pas accès à tes fichiers : une capture d&apos;écran d&apos;entretien s&apos;ajoute dans
          l&apos;app (Entretiens, la fiche, Captures), et le PDF de ton CV adapté à une offre se génère dans Mon CV — Claude te
          donne le lien de la bonne page. Sans abonnement, le connecteur répond seulement qu&apos;il faut{" "}
          <Link href={PAYWALL_PATH}>s&apos;abonner</Link>.
        </p>
      </section>

      <section id="retirer">
        <h2>Retirer l&apos;accès</h2>
        <p>
          Dans Kairo, ouvre <Link href="/reglages#applications">Réglages › Applications connectées</Link> et clique
          « Révoquer » en face de l&apos;application : elle perd l&apos;accès tout de suite, et un jeton déjà émis expire au plus
          tard dans l&apos;heure. Tu peux aussi retirer le connecteur dans les réglages de Claude ; la révocation dans Kairo
          reste la plus sûre.
        </p>
        <p>
          Ce que Claude lit de ton compte passe ensuite par Claude, selon ses propres conditions :{" "}
          <Link href={`${LEGAL_PATHS.privacy}#assistant-connecte`}>notre politique de confidentialité</Link> le détaille. Une
          question, un souci : <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </section>
    </>
  );
}
