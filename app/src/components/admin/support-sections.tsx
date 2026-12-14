"use client";

/**
 * Support (admin v3) : les deux blocs qui agissent. « Comptes suspendus » rend l'accès en trois temps
 * (aperçu, confirmation, journal : le geste et l'aperçu de la palette, `Confirm` de Santé) ; « Trouver un
 * compte » interroge la recherche de la palette (`admin_account_search`, deux caractères au moins ; par
 * `findAccountsAction`, où un échec se dit au lieu de se lire « aucun compte ») et
 * renvoie aux gestes existants : la fiche, un brouillon d'e-mail, Gmail, ou la palette posée sur le compte.
 * Rien n'est lu au chargement : la recherche ne part qu'à la saisie.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { findAccountsAction, unblockAccountAction, type ActionResult } from "@/app/admin/actions";
import { accountHref } from "@/lib/admin/accounts";
import { whenLabel, type Blocked } from "@/lib/admin/health";
import { planAction, rankAccounts, searchable, SEARCH_MIN_CHARS, type PaletteAccount } from "@/lib/admin/palette";
import { messagesHref, writeHref } from "@/lib/admin/support";
import { AccountLink } from "./account-link";
import { openAdminPalette } from "./admin-command-menu";
import { AdminState } from "./block-state";
import { Confirm } from "./health-actions";

/** Les comptes suspendus : qui, pourquoi, depuis quand ; « Rendre l'accès » après l'aperçu. */
export function SuspendedList({ list, now }: { list: Blocked[]; now: string }) {
  const router = useRouter();
  const [result, setResult] = useState<ActionResult | null>(null);
  const said = useRef<HTMLParagraphElement>(null);
  const at = new Date(now);

  // Le bouton pressé part avec sa ligne : le focus va à la phrase qui dit ce qui s'est passé.
  useEffect(() => {
    if (result) said.current?.focus();
  }, [result]);

  return (
    <>
      {list.length === 0 ? (
        <AdminState kind="empty">Aucun compte suspendu.</AdminState>
      ) : (
        <ul className="adm-rows sp-blocked">
          {list.map((b) => {
            const plan = planAction("unblock", { id: b.userId, email: b.email, isOwner: false, blocked: true }, { billing: false });
            return (
              <li key={b.userId}>
                <span className="hs-who">
                  <AccountLink id={b.userId} email={b.email} />
                  <span className="hs-sub">
                    {b.reason ? `« ${b.reason} »` : "sans raison notée"}
                    {b.blockedAt ? (
                      <>
                        {" · "}
                        <time dateTime={b.blockedAt}>{whenLabel(b.blockedAt, at)}</time>
                      </>
                    ) : null}
                  </span>
                </span>
                {plan.kind === "confirm" ? (
                  <Confirm
                    label="Rendre l’accès…"
                    preview={plan.preview}
                    confirm={plan.confirm}
                    run={() => unblockAccountAction(b.userId)}
                    onResult={(r) => {
                      setResult(r);
                      // La liste, la phrase de tête et les gestes récents se relisent (deux appels).
                      if (r.ok) router.refresh();
                    }}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {result ? (
        <p ref={said} tabIndex={-1} className={result.ok ? "adm-done hs-result sp-said" : "adm-error hs-result sp-said"} role={result.ok ? "status" : "alert"}>
          {result.message}
        </p>
      ) : null}
    </>
  );
}

/** Délai après la dernière frappe avant de chercher (celui de la palette). */
const DEBOUNCE_MS = 180;

/** Trouver un compte par son adresse ou son nom, puis aller à ses gestes. */
export function AccountFinder({ labelledBy }: { labelledBy: string }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ q: string; accounts: PaletteAccount[]; failed: boolean } | null>(null);
  const q = query.trim();
  const searching = searchable(query);

  useEffect(() => {
    if (!searching) return;
    let live = true;
    const t = window.setTimeout(() => {
      findAccountsAction(q).then(
        (accounts) => live && setFound({ q, accounts: accounts ?? [], failed: accounts === null }),
        () => live && setFound({ q, accounts: [], failed: true }),
      );
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q, searching]);

  const fresh = searching && found?.q === q ? found : null;
  const accounts = fresh ? rankAccounts(q, fresh.accounts) : [];
  const status = !searching
    ? q
      ? `La recherche part à ${SEARCH_MIN_CHARS} caractères.`
      : "Par adresse ou par nom. La fiche du compte porte tous les gestes."
    : !fresh
      ? "Recherche du compte…"
      : fresh.failed
        ? "La recherche n’a pas abouti. Modifie la saisie pour la relancer."
        : accounts.length === 0
          ? "Aucun compte ne répond à cette saisie."
          : `${accounts.length} ${accounts.length > 1 ? "comptes trouvés" : "compte trouvé"}.`;

  return (
    <div className="sp-find">
      <input
        className="field-in sp-find-in"
        type="search"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="lea@exemple.org, ou Léa"
        aria-labelledby={labelledBy}
        aria-describedby={`${id}-status`}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <p id={`${id}-status`} className={`hs-note sp-find-status${fresh?.failed ? " adm-error" : ""}`} role="status">
        {status}
      </p>
      {accounts.length > 0 ? (
        <ul className="adm-rows sp-found">
          {accounts.map((a) => {
            const write = a.isOwner ? null : writeHref(a.email);
            const messages = a.isOwner ? null : messagesHref(a.email);
            return (
              <li key={a.id}>
                <span className="hs-who">
                  <Link href={accountHref(a.id)} className="adm-acc">
                    {a.email ?? "Compte sans adresse"}
                  </Link>
                  {a.name || a.isOwner || a.blocked ? (
                    <span className="hs-sub">
                      {a.name}
                      {a.isOwner ? <span className="health-mark sp-mark">toi</span> : a.blocked ? <span className="health-mark is-warn sp-mark">suspendu</span> : null}
                    </span>
                  ) : null}
                </span>
                <span className="sp-found-do">
                  {write ? (
                    <a className="btn btn-ghost btn-sm" href={write}>
                      Écrire
                    </a>
                  ) : null}
                  {messages ? (
                    <a className="btn btn-ghost btn-sm" href={messages} target="_blank" rel="noopener noreferrer">
                      Ses messages <span aria-hidden="true">↗</span>
                      <span className="sr-only"> dans Gmail (nouvel onglet)</span>
                    </a>
                  ) : null}
                  {a.isOwner ? null : (
                    <button type="button" className="btn btn-ghost btn-sm" aria-haspopup="dialog" onClick={() => openAdminPalette(a)}>
                      Autres gestes…
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
