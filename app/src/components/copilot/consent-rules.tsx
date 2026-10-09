"use client";

import { useEffect, useState } from "react";
import { ATTESTATION_CHOICES, ATTESTATION_LABELS, ATTESTATION_TYPES, type AttestationChoice, type AttestationType } from "@/lib/copilot";
import { consentRules, setConsentRule } from "@/lib/copilot-client";

/**
 * Réglages › Copilote › « Cases de consentement » (spec § 7.5, migration 083) : pour chacun des
 * dix types de case, ce que Kairo fait — cocher pour toi, te demander, laisser décochée. Une
 * case n'est jamais cochée d'office : seulement par la règle écrite ici, par la personne.
 * Libellés : ceux de la spec, mot pour mot.
 */
const CHOICE_LABELS: Record<AttestationChoice, string> = {
  check: "Cocher pour moi",
  ask: "Me demander",
  leave: "Laisser décochée",
};
/** Les trois types qui sont des déclarations de fait, pas des consentements. */
const FIRST_DECLARATION: AttestationType = "criminal_record";

type Choices = Record<AttestationType, AttestationChoice>;

/** La vue seule : les dix types, leurs trois choix. Aucune donnée lue ici. */
export function ConsentRulesView({ choices, saving, onChange }: { choices: Choices; saving: AttestationType | null; onChange: (type: AttestationType, choice: AttestationChoice) => void }) {
  const allChecked = ATTESTATION_TYPES.every((type) => choices[type] === "check");
  return (
    <div className="consent">
      <p className="set-intro">
        {allChecked
          ? "Tes règles sont toutes sur « cocher pour moi ». Change un type quand tu veux."
          : "Pour chaque type de case, dis à Kairo quoi faire. Sans règle, il te demande."}
      </p>
      <div className="consent-list">
        {ATTESTATION_TYPES.map((type) => (
          <div key={type}>
            {type === FIRST_DECLARATION ? (
              <p className="consent-help">Ici tu ne consens pas, tu déclares : « cocher pour moi » dit que c&apos;est vrai pour toi.</p>
            ) : null}
            <fieldset className="consent-row" disabled={saving === type}>
              <legend className="consent-type">
                <span className="consent-title">{ATTESTATION_LABELS[type].title}</span>
                <span className="consent-example">« {ATTESTATION_LABELS[type].example} »</span>
              </legend>
              <div className="consent-choices">
                {ATTESTATION_CHOICES.map((choice) => (
                  <label className="consent-choice" key={choice}>
                    <input type="radio" name={`consent-${type}`} checked={choices[type] === choice} onChange={() => onChange(type, choice)} />
                    <span>{CHOICE_LABELS[choice]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        ))}
      </div>
      <p className="consent-help">
        Cocher pour moi : Kairo applique ton accord — si la case est tournée à l&apos;envers (« cochez pour ne pas recevoir… »), il la laisse décochée.
      </p>
      <p className="consent-help">
        Une case que Kairo ne reconnaît pas, ou qui engage à autre chose (arbitrage, cession de droits…), t&apos;est toujours posée.
      </p>
    </div>
  );
}

export function ConsentRules() {
  const [choices, setChoices] = useState<Choices | null>(null);
  const [saving, setSaving] = useState<AttestationType | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void consentRules().then((reply) => (reply.ok ? setChoices(reply.choices) : setError(reply.message)));
  }, []);

  async function change(type: AttestationType, choice: AttestationChoice) {
    if (!choices || choices[type] === choice) return;
    const before = choices;
    setError(null);
    setSaving(type);
    setChoices({ ...choices, [type]: choice });
    const reply = await setConsentRule(type, choice);
    setSaving(null);
    if (!reply.ok) {
      // Rien n'a été enregistré : l'écran revient à ce que la base porte.
      setChoices(before);
      setError(reply.message);
    }
  }

  return (
    <>
      {choices ? <ConsentRulesView choices={choices} saving={saving} onChange={(type, choice) => void change(type, choice)} /> : error ? null : <p className="block-empty" role="status">Lecture de tes règles…</p>}
      {error ? <p className="login-msg error" role="alert">{error}</p> : null}
    </>
  );
}
