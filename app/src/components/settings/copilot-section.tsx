"use client";

import { ConsentRules } from "@/components/copilot/consent-rules";
import { PairExtension } from "@/components/copilot/pair-extension";
import { INSTALL_GUIDE, installUrl } from "@/lib/copilot-client";

/**
 * Réglages → « Copilote » : installer l'extension Chrome du copilote, la connecter à ce
 * compte, voir celles qui le sont, les déconnecter ; et les règles de cases de consentement,
 * type par type. L'ancre `#copilote` est celle que le panneau de l'extension ouvre.
 */
export function CopilotSection() {
  const install = installUrl();
  return (
    <section className="set-sect" id="copilote">
      <h2>Copilote</h2>
      <p className="set-intro">
        L&apos;extension Kairo pour Chrome remplit le formulaire de candidature dans ton navigateur, à
        partir de ton profil candidat ; tu relis et tu envoies toi-même.
      </p>
      <ol className="set-steps">
        <li>
          {install ? (
            <a className="tlink" href={install} target="_blank" rel="noopener noreferrer">Installe l&apos;extension depuis le Chrome Web Store</a>
          ) : (
            // Pas encore sur le Chrome Web Store : le guide dit comment l'installer à la main.
            <a className="tlink" href={INSTALL_GUIDE} target="_blank" rel="noopener noreferrer">Installe l&apos;extension Kairo dans Chrome (guide, 2 minutes)</a>
          )}
        </li>
        <li>Connecte-la à ton compte : Kairo affiche un code, tu le tapes dans son panneau.</li>
        <li>Ouvre une offre et clique sur « Candidater avec le copilote ».</li>
      </ol>
      <PairExtension />
      <h3 className="consent-heading" id="cases-de-consentement">Cases de consentement</h3>
      <ConsentRules />
    </section>
  );
}
