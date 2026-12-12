"use client";

/**
 * La barre d'actions de la fiche : écrire et voir ses messages (des liens : brouillon d'e-mail, recherche
 * Gmail, l'app ne lit rien), puis les actions qui existaient déjà (voir comme, offrir des mois, suspendre ou
 * rendre l'accès, Stripe, supprimer), en une rangée de boutons. Un seul formulaire
 * déplié à la fois, sous la barre. Chaque action reste gardée et journalisée côté serveur.
 */
import { useId, useState, useTransition } from "react";
import { GIFT_MONTHS } from "@/lib/admin/admin-core";
import { messagesHref, writeHref } from "@/lib/admin/support";
import {
  blockAccountAction,
  deleteAccountAction,
  giftMonthsAction,
  startViewAsAction,
  unblockAccountAction,
  type ActionResult,
} from "@/app/admin/actions";

type Open = "gift" | "block" | "delete" | null;

// Comme Réglages › Supprimer le compte : l'adresse retapée, casse et espaces autour ignorés.
const sameAddress = (typed: string, email: string) => typed.trim().toLowerCase() === email.trim().toLowerCase();

export function AccountPanelActions({
  userId,
  email,
  blocked,
  blockReason,
  giftExtends,
  stripeUrl,
  billing,
  onChanged,
  onDeleted,
}: {
  userId: string;
  email: string | null;
  blocked: boolean;
  blockReason: string | null;
  /** `null` : la fiche n'est pas encore lue. */
  giftExtends: boolean | null;
  stripeUrl: string | null;
  billing: boolean;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState<Open>(null);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [months, setMonths] = useState<number>(1);
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const write = writeHref(email);
  const messages = messagesHref(email);

  function toggle(which: Exclude<Open, null>) {
    setResult(null);
    setOpen((o) => (o === which ? null : which));
  }

  function run(action: () => Promise<ActionResult>, after?: (r: ActionResult) => void) {
    start(async () => {
      const r = await action();
      setResult(r);
      if (r.ok) setOpen(null);
      after?.(r);
    });
  }

  // Échap dans un formulaire déplié le replie, sans fermer la fiche.
  function onFormKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(null);
    }
  }

  return (
    <div className="acc-actions">
      <div className="acc-actbar" role="group" aria-label="Actions sur ce compte">
        {write ? (
          <a className="btn btn-ghost btn-sm" href={write}>
            Écrire
          </a>
        ) : null}
        {messages ? (
          <a className="btn btn-ghost btn-sm" href={messages} target="_blank" rel="noopener noreferrer">
            Voir ses messages <span aria-hidden="true">↗</span>
            <span className="sr-only"> dans Gmail (nouvel onglet)</span>
          </a>
        ) : null}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={pending}
          // Une vue ouverte redirige vers l'app : seul un refus revient ici.
          onClick={() => run(() => startViewAsAction(userId))}
        >
          Voir comme…
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-expanded={open === "gift"}
          aria-controls={`${id}-gift`}
          disabled={pending || !billing}
          title={billing ? undefined : "Stripe n’est pas configuré ici."}
          onClick={() => toggle("gift")}
        >
          Offrir des mois
        </button>
        {blocked ? (
          <button type="button" className="btn btn-ghost btn-sm" disabled={pending} onClick={() => run(() => unblockAccountAction(userId), (r) => r.ok && onChanged())}>
            Rendre l’accès
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-expanded={open === "block"}
            aria-controls={`${id}-block`}
            disabled={pending}
            onClick={() => toggle("block")}
          >
            Suspendre
          </button>
        )}
        {stripeUrl ? (
          <a className="btn btn-ghost btn-sm" href={stripeUrl} target="_blank" rel="noopener noreferrer">
            Stripe <span aria-hidden="true">↗</span>
            <span className="sr-only"> (nouvel onglet)</span>
          </a>
        ) : null}
        <button
          type="button"
          className="btn btn-text btn-sm danger"
          aria-expanded={open === "delete"}
          aria-controls={`${id}-delete`}
          disabled={pending || !email}
          onClick={() => toggle("delete")}
        >
          Supprimer…
        </button>
      </div>

      {blocked && blockReason ? <p className="acc-note">Suspendu : « {blockReason} ».</p> : null}

      {open === "gift" ? (
        <form
          id={`${id}-gift`}
          className="acc-form"
          onKeyDown={onFormKey}
          onSubmit={(e) => {
            e.preventDefault();
            run(() => giftMonthsAction(userId, months), (r) => r.ok && onChanged());
          }}
        >
          <p>
            {giftExtends === null
              ? "La façon d’offrir sera choisie au moment de l’envoi."
              : giftExtends
                ? "L’échéance de l’abonnement est repoussée d’autant : rien n’est prélevé d’ici là, puis le prix reprend, remises comprises."
                : "Pas d’abonnement en cours : un abonnement offert, qui s’arrête seul à son terme. Aucun prélèvement."}
          </p>
          <div className="acc-form-row">
            <label className="sr-only" htmlFor={`${id}-months`}>
              Nombre de mois
            </label>
            <select id={`${id}-months`} className="field-in" value={months} onChange={(e) => setMonths(Number(e.target.value))} disabled={pending} autoFocus>
              {GIFT_MONTHS.map((m) => (
                <option key={m} value={m}>
                  {m} mois
                </option>
              ))}
            </select>
            <button type="submit" className="btn btn-sm" disabled={pending}>
              {pending ? "Envoi à Stripe…" : `Offrir ${months} mois`}
            </button>
            <button type="button" className="btn btn-text btn-sm" onClick={() => setOpen(null)} disabled={pending}>
              Annuler
            </button>
          </div>
        </form>
      ) : null}

      {open === "block" ? (
        <form
          id={`${id}-block`}
          className="acc-form"
          onKeyDown={onFormKey}
          onSubmit={(e) => {
            e.preventDefault();
            run(() => blockAccountAction(userId, reason), (r) => {
              if (r.ok) {
                setReason("");
                onChanged();
              }
            });
          }}
        >
          <p>Le compte n’entre plus dans Kairo et plus aucune IA ne tourne pour lui. Rien n’est effacé, l’abonnement n’est pas touché ; l’accès se rend à tout moment.</p>
          <label className="sr-only" htmlFor={`${id}-reason`}>
            Raison, pour toi (facultatif)
          </label>
          <input
            id={`${id}-reason`}
            className="field-in"
            placeholder="Raison, pour toi (facultatif)"
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={pending}
            autoFocus
          />
          <div className="acc-form-row">
            <button type="submit" className="btn btn-sm adm-danger" disabled={pending}>
              {pending ? "Suspension…" : "Suspendre l’accès"}
            </button>
            <button type="button" className="btn btn-text btn-sm" onClick={() => setOpen(null)} disabled={pending}>
              Garder l’accès
            </button>
          </div>
        </form>
      ) : null}

      {open === "delete" && email ? (
        <form
          id={`${id}-delete`}
          className="acc-form"
          onKeyDown={onFormKey}
          onSubmit={(e) => {
            e.preventDefault();
            if (!sameAddress(typed, email)) return;
            run(() => deleteAccountAction(userId, typed), (r) => r.ok && onDeleted());
          }}
        >
          <p>
            Seulement à la demande écrite de la personne. L’abonnement est résilié, ses fichiers et ses données sont effacés, elle reçoit l’e-mail de
            confirmation. Rien ne se récupère ensuite.
          </p>
          <label className="sr-only" htmlFor={`${id}-confirm`}>
            Adresse du compte, pour confirmer
          </label>
          <input
            id={`${id}-confirm`}
            className="field-in"
            placeholder="Retape l’adresse du compte"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            disabled={pending}
            autoFocus
          />
          <div className="acc-form-row">
            <button type="submit" className="btn btn-sm adm-danger" disabled={pending || !sameAddress(typed, email)} aria-busy={pending}>
              {pending ? "Suppression…" : "Supprimer définitivement"}
            </button>
            <button type="button" className="btn btn-text btn-sm" onClick={() => setOpen(null)} disabled={pending}>
              Garder le compte
            </button>
          </div>
        </form>
      ) : null}

      {result ? (
        <p className={result.ok ? "adm-done acc-result" : "adm-error acc-result"} role={result.ok ? "status" : "alert"}>
          {result.message}
        </p>
      ) : null}
    </div>
  );
}
