"use client";

import { useState, useTransition } from "react";
import { GIFT_MONTHS } from "@/lib/admin/admin-core";
import {
  blockAccountAction,
  giftMonthsAction,
  startViewAsAction,
  unblockAccountAction,
  type ActionResult,
} from "@/app/admin/actions";

function Result({ result }: { result: ActionResult | null }) {
  if (!result) return null;
  return (
    <p className={result.ok ? "adm-done" : "adm-error"} role={result.ok ? "status" : "alert"}>
      {result.message}
    </p>
  );
}

export function ViewAsButton({ userId, disabled }: { userId: string; disabled?: boolean }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  return (
    <div className="adm-action">
      <div className="adm-action-text">
        <h3>Voir comme ce compte</h3>
        <p>L’app telle que la personne la voit, en lecture seule : rien n’est enregistré. La vue se ferme seule au bout de 30 minutes.</p>
      </div>
      <div className="adm-action-do">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={pending || disabled}
          // Une action qui réussit redirige vers l'app : seul un refus revient ici.
          onClick={() => start(async () => setResult(await startViewAsAction(userId)))}
        >
          {pending ? "Ouverture…" : "Ouvrir la vue"}
        </button>
        <Result result={result} />
      </div>
    </div>
  );
}

export function GiftMonthsForm({ userId, disabled, note }: { userId: string; disabled?: boolean; note: string }) {
  const [pending, start] = useTransition();
  const [months, setMonths] = useState<number>(1);
  const [result, setResult] = useState<ActionResult | null>(null);
  return (
    <form
      className="adm-action"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => setResult(await giftMonthsAction(userId, months)));
      }}
    >
      <div className="adm-action-text">
        <h3>Offrir des mois</h3>
        <p>{note}</p>
      </div>
      <div className="adm-action-do">
        <span className="adm-inline">
          <label className="sr-only" htmlFor="adm-gift-months">
            Nombre de mois
          </label>
          <select
            id="adm-gift-months"
            className="field-in"
            value={months}
            onChange={(e) => setMonths(Number(e.target.value))}
            disabled={pending || disabled}
          >
            {GIFT_MONTHS.map((m) => (
              <option key={m} value={m}>
                {m} mois
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-ghost btn-sm" disabled={pending || disabled}>
            {pending ? "Envoi à Stripe…" : `Offrir ${months} mois`}
          </button>
        </span>
        <Result result={result} />
      </div>
    </form>
  );
}

export function BlockForm({ userId, blocked, reason }: { userId: string; blocked: boolean; reason: string | null }) {
  const [pending, start] = useTransition();
  const [text, setText] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);

  if (blocked) {
    return (
      <div className="adm-action">
        <div className="adm-action-text">
          <h3>Accès suspendu</h3>
          <p>
            Le compte n’entre plus dans Kairo et plus aucune IA ne tourne pour lui. Ses données restent intactes.
            {reason ? ` Raison notée : « ${reason} ».` : ""}
          </p>
        </div>
        <div className="adm-action-do">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={pending}
            onClick={() => start(async () => setResult(await unblockAccountAction(userId)))}
          >
            {pending ? "Un instant…" : "Rendre l’accès"}
          </button>
          <Result result={result} />
        </div>
      </div>
    );
  }

  return (
    <form
      className="adm-action"
      onSubmit={(e) => {
        e.preventDefault();
        if (!confirming) {
          setConfirming(true);
          return;
        }
        start(async () => {
          setResult(await blockAccountAction(userId, text));
          setConfirming(false);
        });
      }}
    >
      <div className="adm-action-text">
        <h3>Suspendre l’accès</h3>
        <p>Le compte ne peut plus entrer dans Kairo et plus aucune IA ne tourne pour lui. Rien n’est effacé, l’abonnement Stripe n’est pas touché ; tu peux rendre l’accès à tout moment.</p>
      </div>
      <div className="adm-action-do">
        <label className="sr-only" htmlFor="adm-block-reason">
          Raison (facultative, pour toi)
        </label>
        <input
          id="adm-block-reason"
          className="field-in"
          placeholder="Raison, pour toi (facultatif)"
          maxLength={200}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={pending}
        />
        <span className="adm-inline">
          <button type="submit" className={confirming ? "btn btn-sm adm-danger" : "btn btn-text danger btn-sm"} disabled={pending}>
            {pending ? "Suspension…" : confirming ? "Confirmer la suspension" : "Suspendre l’accès"}
          </button>
          {confirming && !pending ? (
            <button type="button" className="btn btn-text btn-sm" onClick={() => setConfirming(false)}>
              Garder l’accès
            </button>
          ) : null}
        </span>
        <Result result={result} />
      </div>
    </form>
  );
}
