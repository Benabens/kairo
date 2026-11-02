"use client";

import { useActionState, useEffect, useState } from "react";
import { sendMagicLink, verifyEmailCode, type LoginState } from "./actions";
import type { Attribution } from "@/lib/attribution";
import { AttributionFields } from "./attribution-fields";
import { Turnstile } from "./turnstile";

const INITIAL: LoginState = {};

/**
 * Lien ET code par e-mail. Un seul formulaire, une seule adresse : « Recevoir un lien et un code »
 * l'envoie, « Se connecter avec le code » (formAction) vérifie le code (lib/auth-link.ts). Le code
 * s'ouvre après l'envoi, au clic sur « J'ai déjà un code », ou d'emblée quand un lien vient
 * d'échouer (`codeFirst`).
 *
 * `captchaSiteKey` : clé Turnstile lue par le serveur (lib/captcha.ts) ; absente = pas de défi.
 */
export function LoginForm({
  captchaSiteKey,
  attribution = null,
  codeFirst = false,
  next = null,
}: {
  captchaSiteKey?: string | null;
  attribution?: Attribution | null;
  codeFirst?: boolean;
  next?: string | null;
}) {
  const [sent, send, sending] = useActionState(sendMagicLink, INITIAL);
  const [checked, verify, verifying] = useActionState(verifyEmailCode, INITIAL);
  const [wantCode, setWantCode] = useState(codeFirst);
  // Champs CONTRÔLÉS : React 19 vide les champs libres d'un formulaire après chaque action — sans
  // cela, l'adresse disparaît à l'envoi et « Se connecter avec le code » bute sur `required`.
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const codeOpen = wantCode || Boolean(sent.ok);
  const entering = verifying || Boolean(checked.redirect);

  // Code accepté : navigation complète, le middleware (paywall, consentement) passe.
  useEffect(() => {
    if (checked.redirect) window.location.assign(checked.redirect);
  }, [checked.redirect]);

  return (
    <form action={send} className="login-form">
      <AttributionFields attribution={attribution} />
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <label className="lab" htmlFor="email">
        <b>Adresse email</b>
      </label>
      <input
        id="email"
        name="email"
        type="email"
        required
        autoFocus={!sent.ok}
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="prenom@exemple.com"
        className="field-in"
        aria-invalid={sent.error ? true : undefined}
        aria-describedby={sent.error ? "login-err" : undefined}
      />
      {sent.error ? <p className="login-msg error" role="alert" id="login-err">{sent.error}</p> : null}
      {sent.ok ? <p className="login-msg ok" role="status">{sent.ok}</p> : null}
      {codeOpen ? (
        <>
          <label className="lab" htmlFor="code">
            <b>Code reçu par e-mail</b>
          </label>
          <input
            id="code"
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus={Boolean(sent.ok)}
            maxLength={14}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="123456"
            className="field-in login-code"
            aria-invalid={checked.error ? true : undefined}
            aria-describedby={checked.error ? "code-err" : undefined}
          />
          {checked.error ? <p className="login-msg error" role="alert" id="code-err">{checked.error}</p> : null}
          {/* Premier bouton du formulaire : Entrée dans le champ du code vérifie le code. */}
          <button className="btn btn-primary btn-block" formAction={verify} disabled={entering}>
            {entering ? "Connexion…" : "Se connecter avec le code"}
          </button>
        </>
      ) : null}
      {captchaSiteKey ? <Turnstile siteKey={captchaSiteKey} resetKey={sent} /> : null}
      <button className={codeOpen ? "btn btn-ghost btn-block" : "btn btn-primary btn-block"} disabled={sending}>
        {sending ? "Envoi…" : codeOpen ? "Recevoir un nouveau lien et un code" : "Recevoir un lien et un code"}
      </button>
      {codeOpen ? null : (
        <button type="button" className="login-switch" onClick={() => setWantCode(true)}>
          J&apos;ai déjà un code
        </button>
      )}
    </form>
  );
}
