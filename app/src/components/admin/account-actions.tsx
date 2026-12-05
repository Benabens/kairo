"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { GIFT_MONTHS } from "@/lib/admin/admin-core";
import {
  blockAccountAction,
  deleteAccountAction,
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

// Comme Réglages › Supprimer le compte : l'adresse retapée, casse et espaces autour ignorés.
const sameAddress = (typed: string, email: string) => typed.trim().toLowerCase() === email.trim().toLowerCase();

export function DeleteAccountForm({ userId, email }: { userId: string; email: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<ActionResult | null>(null);
  const ready = Boolean(email) && sameAddress(typed, email ?? "");

  return (
    <form
      className="adm-action"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        start(async () => {
          const r = await deleteAccountAction(userId, typed);
          setResult(r);
          // Le compte n'existe plus : sa fiche non plus. Le journal de la vue d'ensemble garde la trace.
          if (r.ok) router.replace("/admin");
        });
      }}
    >
      <div className="adm-action-text">
        <h3>Supprimer le compte</h3>
        <p>
          Seulement à la demande écrite de la personne (elle peut aussi le faire elle-même, dans Réglages). L’abonnement est résilié, ses fichiers et
          ses données sont effacés, et elle reçoit l’e-mail de confirmation. Rien ne se récupère ensuite.
        </p>
      </div>
      <div className="adm-action-do">
        {open ? (
          <>
            <label className="sr-only" htmlFor="adm-delete-confirm">
              Adresse du compte, pour confirmer
            </label>
            <input
              id="adm-delete-confirm"
              className="field-in"
              placeholder="Retape l’adresse du compte"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              disabled={pending}
            />
            <span className="adm-inline">
              <button type="submit" className="btn btn-sm adm-danger" disabled={pending || !ready} aria-busy={pending}>
                {pending ? "Suppression…" : "Supprimer définitivement"}
              </button>
              {!pending ? (
                <button
                  type="button"
                  className="btn btn-text btn-sm"
                  onClick={() => {
                    setOpen(false);
                    setTyped("");
                  }}
                >
                  Garder le compte
                </button>
              ) : null}
            </span>
          </>
        ) : (
          <button type="button" className="btn btn-text danger btn-sm" onClick={() => setOpen(true)} disabled={!email}>
            Supprimer le compte…
          </button>
        )}
        <Result result={result} />
      </div>
    </form>
  );
}
