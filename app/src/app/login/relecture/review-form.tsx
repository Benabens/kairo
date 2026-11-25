"use client";

import { useActionState, useEffect, useState } from "react";
import type { LoginState } from "../actions";
import { Turnstile } from "../turnstile";
import { signInForReview } from "./actions";

const INITIAL: LoginState = {};

/** Adresse + mot de passe d'un compte de relecture (actions.ts). Champs contrôlés, comme LoginForm. */
export function ReviewForm({ captchaSiteKey, next = null }: { captchaSiteKey?: string | null; next?: string | null }) {
  const [state, signIn, pending] = useActionState(signInForReview, INITIAL);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const entering = pending || Boolean(state.redirect);

  // Navigation complète : le middleware (paywall, consentement OAuth) passe.
  useEffect(() => {
    if (state.redirect) window.location.assign(state.redirect);
  }, [state.redirect]);

  return (
    <form action={signIn} className="login-form">
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <label className="lab" htmlFor="email">
        <b>Adresse email</b>
      </label>
      <input
        id="email"
        name="email"
        type="email"
        required
        autoFocus
        autoComplete="username"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="field-in"
        aria-invalid={state.error ? true : undefined}
        aria-describedby={state.error ? "review-err" : undefined}
      />
      <label className="lab" htmlFor="password">
        <b>Mot de passe</b>
      </label>
      <input
        id="password"
        name="password"
        type="password"
        required
        autoComplete="current-password"
        maxLength={200}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className="field-in"
        aria-invalid={state.error ? true : undefined}
        aria-describedby={state.error ? "review-err" : undefined}
      />
      {state.error ? <p className="login-msg error" role="alert" id="review-err">{state.error}</p> : null}
      {captchaSiteKey ? <Turnstile siteKey={captchaSiteKey} resetKey={state} /> : null}
      <button className="btn btn-primary btn-block" disabled={entering}>
        {entering ? "Connexion…" : "Se connecter"}
      </button>
    </form>
  );
}
