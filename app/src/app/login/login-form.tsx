"use client";

import { useActionState } from "react";
import { sendMagicLink, type LoginState } from "./actions";

const INITIAL: LoginState = {};

export function LoginForm() {
  const [state, action, pending] = useActionState(sendMagicLink, INITIAL);

  return (
    <form action={action} className="login-form">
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
      />
      {state.error ? <p className="login-msg error">{state.error}</p> : null}
      {state.ok ? <p className="login-msg ok">{state.ok}</p> : null}
      <button
        className="btn btn-primary"
        disabled={pending}
        style={{ width: "100%" }}
      >
        {pending ? "Envoi…" : "Recevoir le lien de connexion"}
      </button>
    </form>
  );
}
