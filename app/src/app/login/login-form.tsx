"use client";

import { useActionState } from "react";
import { sendMagicLink, type LoginState } from "./actions";
import type { Attribution } from "@/lib/attribution";
import { AttributionFields } from "./attribution-fields";
import { Turnstile } from "./turnstile";

const INITIAL: LoginState = {};

/** `captchaSiteKey` : clé Turnstile lue par le serveur (lib/captcha.ts) ; absente = pas de défi. */
export function LoginForm({
  captchaSiteKey,
  attribution = null,
}: {
  captchaSiteKey?: string | null;
  attribution?: Attribution | null;
}) {
  const [state, action, pending] = useActionState(sendMagicLink, INITIAL);

  return (
    <form action={action} className="login-form">
      <AttributionFields attribution={attribution} />
      <label className="lab" htmlFor="email">
        <b>Adresse email</b>
      </label>
      <input
        id="email"
        name="email"
        type="email"
        required
        autoFocus
        autoComplete="email"
        placeholder="prenom@exemple.com"
        className="field-in"
        aria-invalid={state.error ? true : undefined}
        aria-describedby={state.error ? "login-err" : undefined}
      />
      {state.error ? <p className="login-msg error" role="alert" id="login-err">{state.error}</p> : null}
      {state.ok ? <p className="login-msg ok" role="status">{state.ok}</p> : null}
      {captchaSiteKey ? <Turnstile siteKey={captchaSiteKey} resetKey={state} /> : null}
      <button className="btn btn-primary btn-block" disabled={pending}>
        {pending ? "Envoi…" : "Recevoir le lien de connexion"}
      </button>
    </form>
  );
}
