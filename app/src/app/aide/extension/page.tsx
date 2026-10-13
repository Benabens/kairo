import type { Metadata } from "next";
import Link from "next/link";
import { installUrl, manualZipUrl } from "@/lib/copilot-client";
import { CONTACT_EMAIL } from "@/lib/legal";

export const metadata: Metadata = { title: "Installer l'extension Kairo" };

/**
 * Guide de l'extension du copilote : l'installer à la main tant qu'elle n'est pas sur le Chrome
 * Web Store, la connecter, la recharger quand elle ne répond plus, la mettre à jour. C'est ici
 * que mènent « Guide d'installation » et « Comment la recharger » (`lib/copilot-client.ts`) :
 * les ancres `#recharger` et `#mettre-a-jour` font partie du contrat.
 */
export default function ExtensionGuidePage() {
  const store = installUrl();
  const zip = manualZipUrl();
  return (
    <>
      <h1>Installer l&apos;extension Kairo</h1>
      <p className="legal-lede">
        L&apos;extension Kairo pour Chrome remplit le formulaire de candidature dans ton navigateur ; tu relis
        et tu envoies toi-même. {store ? (
          <>Elle est sur le Chrome Web Store : <a href={store} target="_blank" rel="noopener noreferrer">installe-la en un clic</a>, puis passe à l&apos;étape 2.</>
        ) : (
          <>Sa fiche du Chrome Web Store est en cours de validation. En attendant, elle s&apos;installe à la main, en deux minutes.</>
        )}
      </p>
      <section id="installer">
        <h2>1. L&apos;installer à la main</h2>
        <ol>
          <li>
            {zip ? (
              <><a href={zip}>Télécharge le fichier de l&apos;extension</a>, puis décompresse-le : tu obtiens le dossier « kairo-copilot ».</>
            ) : (
              <>Décompresse le fichier de l&apos;extension (<code>kairo-copilot-…-unpacked.zip</code>) : tu obtiens le dossier « kairo-copilot ». Tu ne l&apos;as pas ? Écris à <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</>
            )}
          </li>
          <li>Dans Chrome, tape <code>chrome://extensions</code> dans la barre d&apos;adresse (Chrome n&apos;autorise pas les liens vers cette page), puis active « Mode développeur », en haut à droite.</li>
          <li>Clique « Charger l&apos;extension non empaquetée » et choisis le dossier « kairo-copilot ».</li>
          <li>Épingle l&apos;icône Kairo : pièce de puzzle de la barre d&apos;outils, puis l&apos;épingle en face de Kairo.</li>
        </ol>
        <p>Garde le dossier là où il est : Chrome relit l&apos;extension depuis lui à chaque démarrage.</p>
      </section>
      <section id="connecter">
        <h2>2. La connecter à ton compte</h2>
        <p>
          Dans Kairo, ouvre <Link href="/reglages#copilote">Réglages › Copilote</Link> et clique « Connecter l&apos;extension » :
          un code s&apos;affiche. Clique l&apos;icône Kairo dans Chrome et tape ce code dans son panneau. C&apos;est fait une fois par navigateur.
        </p>
      </section>
      <section id="recharger">
        <h2>3. La recharger quand elle ne répond plus</h2>
        <p>
          Kairo te dit que l&apos;extension est installée mais ne répond pas ? Ouvre <code>chrome://extensions</code>, trouve
          la carte « Kairo » et clique la flèche circulaire (« Recharger »). Reviens sur Kairo et clique à nouveau : ta
          connexion est gardée, aucun code n&apos;est redemandé.
        </p>
        <p>
          La carte « Kairo » n&apos;y est plus ? Le dossier a été déplacé ou supprimé : reprends l&apos;étape 1.
        </p>
      </section>
      <section id="mettre-a-jour">
        <h2>4. La mettre à jour</h2>
        <p>
          Version installée à la main : {zip ? <a href={zip}>télécharge le fichier à jour</a> : <>récupère le fichier à jour</>},
          remplace le contenu du dossier « kairo-copilot », puis clique « Recharger » dans <code>chrome://extensions</code>.
          Version du Chrome Web Store : Chrome la met à jour seul ; pour ne pas attendre, clique « Mettre à jour » sur cette même page.
        </p>
      </section>
      <section>
        <h2>Dans quel navigateur</h2>
        <p>
          Chrome sur ordinateur, celui que tu utilises tous les jours. Dans un Chrome piloté par un outil de test ou
          d&apos;automatisation, Google refuse la connexion à ton compte sur les sites des employeurs : le copilote
          n&apos;y sert à rien.
        </p>
      </section>
    </>
  );
}
