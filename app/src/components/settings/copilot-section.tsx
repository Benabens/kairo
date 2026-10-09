"use client";

import { ConsentRules } from "@/components/copilot/consent-rules";
import { PairExtension } from "@/components/copilot/pair-extension";

/**
 * Réglages → « Copilote » : connecter l'extension Chrome du copilote à ce compte, voir celles
 * qui le sont, les déconnecter ; et les règles de cases de consentement, type par type.
 * L'ancre `#copilote` est celle que le panneau de l'extension ouvre.
 */
export function CopilotSection() {
  return (
    <section className="set-sect" id="copilote">
      <h2>Copilote</h2>
      <p className="set-intro">
        L&apos;extension Kairo pour Chrome remplit le formulaire de candidature dans ton navigateur ; tu
        relis et tu envoies toi-même. Connecte-la une fois à ton compte : Kairo affiche un code, tu le
        tapes dans son panneau.
      </p>
      <PairExtension />
      <h3 className="consent-heading" id="cases-de-consentement">Cases de consentement</h3>
      <ConsentRules />
    </section>
  );
}
