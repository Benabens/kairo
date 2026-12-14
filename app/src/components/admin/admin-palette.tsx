"use client";

/**
 * La palette d'actions de l'administration (⌘K), chargée à part. Une seule forme d'action : choisir
 * (au clavier ou à la souris) → l'aperçu dit ce qui va se passer → « Confirmer » appelle l'action
 * serveur existante (`app/admin/actions.ts`, gardée et journalisée en base). Échap revient d'un cran
 * (aperçu → liste → fermée). Ouvrir une fiche ou un onglet n'est qu'une navigation ; « Écrire à » et « Voir les
 * messages de » ouvrent un brouillon d'e-mail ou Gmail (rien n'est envoyé). Aucune suppression
 * de compte ici. Le focus reste dans la palette tant qu'elle est ouverte et revient à l'élément qui l'a
 * ouverte. « Voir les raccourcis clavier » (ou « ? » hors d'une saisie) affiche la liste de `shortcutList`.
 * Règles : `lib/admin/palette.ts`.
 */
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import {
  blockAccountAction,
  failuresAction,
  giftMonthsAction,
  replayJobsAction,
  searchAccountsAction,
  startViewAsAction,
  unblockAccountAction,
  type ActionResult,
} from "@/app/admin/actions";
import { notRead } from "@/lib/admin/admin-core";
import { shortcutList } from "@/lib/admin/nav";
import { planAction, rankAccounts, rankActions, replayPlan, searchable, type ActionKey, type PaletteAccount } from "@/lib/admin/palette";
import { useMac } from "./use-mac";

/** Délai après la dernière frappe avant de chercher un compte (comme la palette de l'app). */
const DEBOUNCE_MS = 180;

type Step =
  | { kind: "list" }
  | { kind: "loading"; title: string }
  | { kind: "preview"; key: ActionKey; title: string; preview: string; confirm: string; jobIds?: string[] }
  | { kind: "done"; result: ActionResult }
  /** La liste des raccourcis ; `direct` : ouverte par « ? », Échap ferme la palette au lieu de revenir à la liste. */
  | { kind: "help"; direct: boolean };

const FOCUSABLE = "input:not([disabled]), button:not([disabled]), textarea, [href]";

export function AdminPalette({
  billing,
  initialAccount = null,
  initialHelp = false,
  onClose,
}: {
  billing: boolean;
  /** Un compte déjà choisi ailleurs (Support › Trouver un compte) : la palette s'ouvre sur ses gestes. */
  initialAccount?: PaletteAccount | null;
  /** Ouverte par « ? » : droit sur la liste des raccourcis. */
  initialHelp?: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [account, setAccount] = useState<PaletteAccount | null>(initialAccount);
  /** Une action sur un compte choisie avant le compte : la liste ne montre plus que des comptes. */
  const [waiting, setWaiting] = useState<ActionKey | null>(null);
  const [found, setFound] = useState<{ q: string; accounts: PaletteAccount[] } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [step, setStep] = useState<Step>(initialHelp ? { kind: "help", direct: true } : { kind: "list" });
  const mac = useMac();
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();

  // Le focus revient à l'élément qui avait ouvert la palette.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  useEffect(
    () => () => {
      const now = document.activeElement;
      if (opener?.isConnected && (!now || now === document.body || !now.isConnected)) opener.focus({ preventScroll: true });
    },
    [opener],
  );

  // Recherche de compte : un appel, après la dernière frappe, jamais sous deux caractères.
  const searching = !account && searchable(query);
  useEffect(() => {
    if (!searching) return;
    const q = query.trim();
    let live = true;
    const t = window.setTimeout(() => {
      searchAccountsAction(q).then(
        (accounts) => live && setFound({ q, accounts }),
        () => {
          if (!live) return;
          setFound({ q, accounts: [] });
          setNote("La recherche n’a pas abouti. Réessaie dans un instant.");
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [query, searching]);

  // Chaque étape pose le focus sur ce qu'on fait ensuite.
  useEffect(() => {
    if (step.kind === "list") input.current?.focus();
    else box.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, [step.kind]);

  const accounts = searching && found?.q === query.trim() ? rankAccounts(query, found.accounts) : [];
  const actions = waiting ? [] : rankActions(query, account);
  const looking = searching && found?.q !== query.trim();

  function pickAccount(a: PaletteAccount) {
    setAccount(a);
    setQuery("");
    setNote(null);
    if (waiting) {
      const key = waiting;
      setWaiting(null);
      choose(key, a);
    }
  }

  function choose(key: ActionKey, acc: PaletteAccount | null = account) {
    setNote(null);
    if (key === "replay") {
      setStep({ kind: "loading", title: "Rejouer les échecs" });
      start(async () => {
        const failed = await failuresAction();
        const plan = failed ? replayPlan(failed) : { kind: "refused" as const, message: notRead("Les échecs", "lus") };
        if (plan.kind === "refused") {
          setStep({ kind: "list" });
          setNote(plan.message);
        } else setStep({ kind: "preview", key, title: plan.title, preview: plan.preview, confirm: plan.confirm, jobIds: plan.jobIds });
      });
      return;
    }
    if (key === "shortcuts") {
      setStep({ kind: "help", direct: false });
      return;
    }
    const needsAccount = !key.startsWith("go:");
    if (needsAccount && !acc) {
      setWaiting(key);
      setQuery("");
      input.current?.focus();
      return;
    }
    const plan = planAction(key, acc, { billing });
    if (plan.kind === "go") {
      onClose();
      router.push(plan.href);
    } else if (plan.kind === "link") {
      // Un brouillon d'e-mail ou Gmail : rien ne part, la palette se ferme.
      onClose();
      if (plan.newTab) window.open(plan.href, "_blank", "noopener,noreferrer");
      else window.location.href = plan.href;
    } else if (plan.kind === "refused") setNote(plan.message);
    else if (plan.kind === "confirm") {
      setReason("");
      setStep({ kind: "preview", key, title: plan.title, preview: plan.preview, confirm: plan.confirm });
    }
  }

  function confirm() {
    if (step.kind !== "preview") return;
    const id = account?.id ?? "";
    start(async () => {
      let result: ActionResult;
      switch (step.key) {
        case "gift":
          result = await giftMonthsAction(id, 1);
          break;
        case "view":
          // Ouverte, la vue emmène dans l'app : seul un refus revient ici.
          result = await startViewAsAction(id);
          break;
        case "block":
          result = await blockAccountAction(id, reason);
          break;
        case "unblock":
          result = await unblockAccountAction(id);
          break;
        case "replay":
          result = await replayJobsAction(step.jobIds ?? []);
          break;
        default:
          result = { ok: false, message: "Action inconnue." };
      }
      setStep({ kind: "done", result });
      // Pas de `router.refresh()` ici : l'action relit déjà la page et la barre. Deux relectures empilées figent l'affichage.
      if (result.ok && account && (step.key === "block" || step.key === "unblock")) setAccount({ ...account, blocked: step.key === "block" });
    });
  }

  /** Échap : d'un cran en arrière ; Tab : reste dans la palette. */
  function onKeyDown(e: React.KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      e.stopPropagation();
      if (!pending) onClose();
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (pending) return;
      if (step.kind === "help" && step.direct) onClose();
      else if (step.kind !== "list") setStep({ kind: "list" });
      else if (waiting) setWaiting(null);
      else onClose();
      return;
    }
    if (e.key === "Backspace" && step.kind === "list" && query === "" && (account || waiting)) {
      e.preventDefault();
      if (waiting) setWaiting(null);
      else setAccount(null);
      return;
    }
    if (e.key === "Tab" && box.current) {
      const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  const waitingLabel = waiting ? rankActions("", null).find((a) => a.key === waiting)?.label : null;
  const placeholder = waiting
    ? "Adresse ou nom du compte…"
    : account
      ? "Que faire sur ce compte ?"
      : "Une action, une adresse ou un nom…";

  return (
    <>
      <div className="cmdk-back" onClick={() => !pending && onClose()} />
      <div ref={box} className="cmdk apal" role="dialog" aria-modal="true" aria-label="Actions rapides de l’administration" onKeyDown={onKeyDown}>
        {step.kind === "list" ? (
          <Command label="Actions rapides" loop shouldFilter={false}>
            {account || waiting ? (
              <div className="apal-scope">
                {waiting ? (
                  <span>
                    <strong>{waitingLabel?.replace(/ …$/, "")}</strong> : choisis le compte
                  </span>
                ) : (
                  <span>
                    Compte <strong>{account?.email ?? "sans adresse"}</strong>
                    {account?.blocked ? <span className="health-mark is-warn">suspendu</span> : null}
                  </span>
                )}
                <button
                  type="button"
                  className="apal-scope-clear"
                  onClick={() => {
                    setWaiting(null);
                    setAccount(null);
                    input.current?.focus();
                  }}
                >
                  Retirer
                </button>
              </div>
            ) : null}
            <Command.Input ref={input} placeholder={placeholder} autoFocus value={query} onValueChange={setQuery} aria-describedby={note ? "apal-note" : undefined} />
            {note ? (
              <p id="apal-note" className="apal-note" role="alert">
                {note}
              </p>
            ) : null}
            <Command.List className="cmdk-list">
              <Command.Empty className="cmdk-empty" role="status">
                {looking ? "Recherche du compte…" : waiting || searching ? "Aucun compte ne répond à cette saisie." : "Aucune action ne répond à cette saisie."}
              </Command.Empty>
              {actions.length > 0 ? (
                <Command.Group heading="Actions">
                  {actions.map((a) => (
                    <Command.Item key={a.key} value={`action:${a.key}`} className="cmdk-item" onSelect={() => choose(a.key)}>
                      <span className="cmdk-label">{a.label}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              ) : null}
              {accounts.length > 0 ? (
                <Command.Group heading="Comptes">
                  {accounts.map((a) => (
                    <Command.Item key={a.id} value={`account:${a.id}`} className="cmdk-item" onSelect={() => pickAccount(a)}>
                      <span className="cmdk-label">{a.email ?? "Compte sans adresse"}</span>
                      {a.name ? <span className="apal-name">{a.name}</span> : null}
                      {a.isOwner ? <span className="health-mark">toi</span> : a.blocked ? <span className="health-mark is-warn">suspendu</span> : null}
                    </Command.Item>
                  ))}
                </Command.Group>
              ) : null}
            </Command.List>
          </Command>
        ) : (
          <div className="apal-step" aria-live="polite">
            {step.kind === "loading" ? (
              <>
                <p className="apal-title">{step.title}</p>
                <p className="apal-text" role="status" tabIndex={-1} data-autofocus>
                  Lecture des échecs…
                </p>
              </>
            ) : step.kind === "preview" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  confirm();
                }}
              >
                <p className="apal-title">{step.title}</p>
                <p className="apal-text">{step.preview}</p>
                {step.key === "block" ? (
                  <label className="apal-field">
                    <span>Raison (facultatif, gardée au journal)</span>
                    <input className="field-in" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
                  </label>
                ) : null}
                <div className="apal-do">
                  <button type="submit" data-autofocus className={step.key === "block" ? "btn btn-sm adm-danger" : "btn btn-primary btn-sm"} disabled={pending}>
                    {pending ? "En cours…" : step.confirm}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={pending} onClick={() => setStep({ kind: "list" })}>
                    Retour
                  </button>
                  <span className="apal-hint" aria-hidden="true">
                    Entrée pour confirmer · Échap pour revenir
                  </span>
                </div>
              </form>
            ) : step.kind === "help" ? (
              <>
                <p className="apal-title">Raccourcis clavier</p>
                <dl className="apal-keys">
                  {shortcutList(mac).map((s) => (
                    <div key={s.label}>
                      <dt>{s.label}</dt>
                      <dd>
                        {s.keys.map((k) => (
                          <kbd key={k}>{k}</kbd>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div className="apal-do">
                  <button type="button" data-autofocus className="btn btn-ghost btn-sm" onClick={onClose}>
                    Fermer
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStep({ kind: "list" })}>
                    Autre action
                  </button>
                  <span className="apal-hint" aria-hidden="true">
                    G puis la lettre, hors d’une saisie
                  </span>
                </div>
              </>
            ) : (
              <>
                <p className={step.result.ok ? "apal-text adm-done" : "apal-text adm-error"} role={step.result.ok ? "status" : "alert"}>
                  {step.result.message}
                </p>
                <div className="apal-do">
                  <button type="button" data-autofocus className="btn btn-ghost btn-sm" onClick={onClose}>
                    Fermer
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStep({ kind: "list" })}>
                    Autre action
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}
