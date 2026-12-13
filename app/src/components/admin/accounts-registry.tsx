"use client";

/**
 * Comptes : le registre (liste dense, vues, tri, recherche) et la fiche en panneau latéral. Tout
 * l'état vit dans l'adresse (`?vue=`, `?tri=`, `?sens=`, `?compte=`), écrite par `history` (Next la
 * suit sans recharger la page) ; la fiche ouverte depuis la liste se lit par une action serveur, en
 * deux appels, et reste en mémoire le temps de la page. Clavier : j / k, Entrée, Échap.
 */
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ago, eur } from "@/lib/admin/admin-core";
import {
  ACCOUNT_VIEWS,
  defaultDir,
  filterView,
  readRegistryParams,
  registryHref,
  registryTotals,
  sortRows,
  totalsParts,
  viewCounts,
  type AccountPanel,
  type RegistryRow,
  type RegistryState,
  type SortKey,
} from "@/lib/admin/accounts";
import { ADMIN_HREF } from "@/lib/admin/morning";
import { formatDateTime } from "@/lib/format";
import { readAccountPanelAction } from "@/app/admin/comptes/actions";
import { AccountPanelView } from "./account-panel";

export interface JournalLine {
  key: string;
  at: string;
  text: string;
  target: { href: string | null; label: string } | null;
}

const COLUMNS: { key: SortKey; label: string; num?: boolean }[] = [
  { key: "adresse", label: "Adresse" },
  { key: "abonnement", label: "Abonnement" },
  { key: "activite", label: "Dernière activité" },
  { key: "ia", label: "IA du mois", num: true },
  { key: "revenu", label: "Revenu du mois", num: true },
  { key: "signal", label: "Signal" },
];

/** Touche tapée dans un champ : j / k / Entrée lui reviennent. */
function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

export function AccountsRegistry({
  rows,
  now,
  moneyKnown,
  journal,
  initialPanel,
  billing,
}: {
  rows: RegistryRow[];
  now: string;
  moneyKnown: boolean;
  journal: JournalLine[];
  initialPanel: AccountPanel | null;
  billing: boolean;
}) {
  const params = useSearchParams();
  const state = useMemo(() => readRegistryParams(Object.fromEntries(params.entries())), [params]);
  const nowDate = useMemo(() => new Date(now), [now]);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState<number | null>(null);
  const [cache, setCache] = useState<Record<string, AccountPanel | null>>({});
  const [failed, setFailed] = useState<{ id: string; message: string } | null>(null);
  const [, startLoading] = useTransition();
  const wanted = useRef<string | null>(null);
  const linkRefs = useRef(new Map<string, HTMLAnchorElement>());
  const titleRef = useRef<HTMLHeadingElement>(null);
  const focusTitle = useRef(false);

  const counts = useMemo(() => viewCounts(rows, nowDate), [rows, nowDate]);
  const parts = useMemo(() => totalsParts(registryTotals(rows)), [rows]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const inView = filterView(rows, state.view, nowDate);
    const found = q ? inView.filter((r) => (r.email ?? "").toLowerCase().includes(q)) : inView;
    return sortRows(found, state.sort);
  }, [rows, state.view, state.sort, query, nowDate]);

  const go = useCallback((next: RegistryState, mode: "push" | "replace") => {
    const href = registryHref(next);
    if (mode === "push") window.history.pushState(null, "", href);
    else window.history.replaceState(null, "", href);
  }, []);

  // La fiche affichée : la plus fraîche entre celle lue par la page (adresse partagée, ou après une
  // action) et celle lue depuis la liste.
  const accountId = state.account;
  const cached = accountId ? cache[accountId] : undefined;
  const fromPage = initialPanel && initialPanel.id === accountId ? initialPanel : undefined;
  const panel = fromPage && (!cached || fromPage.loadedAt >= cached.loadedAt) ? fromPage : cached;
  const row = accountId ? (rows.find((r) => r.id === accountId) ?? null) : null;

  const fetchPanel = useCallback((id: string) => {
    wanted.current = id;
    startLoading(async () => {
      const r = await readAccountPanelAction(id);
      if (wanted.current !== id) return;
      if (r.ok) {
        setFailed(null);
        setCache((c) => ({ ...c, [id]: r.panel }));
      } else {
        setFailed({ id, message: r.message });
      }
    });
  }, []);

  useEffect(() => {
    if (accountId && panel === undefined && wanted.current !== accountId) fetchPanel(accountId);
  }, [accountId, panel, fetchPanel]);

  // Ouverte au clic ou par Entrée : le focus passe au titre de la fiche (lecteur d'écran, Tab).
  useEffect(() => {
    if (accountId && focusTitle.current) {
      focusTitle.current = false;
      titleRef.current?.focus({ preventScroll: true });
    }
  }, [accountId]);

  const open = useCallback(
    (id: string, how: "focus-panel" | "keep-focus") => {
      if (how === "focus-panel") focusTitle.current = true;
      if (id === state.account) {
        if (how === "focus-panel") titleRef.current?.focus({ preventScroll: true });
        return;
      }
      go({ ...state, account: id }, state.account ? "replace" : "push");
    },
    [go, state],
  );

  const close = useCallback(() => {
    const id = state.account;
    go({ ...state, account: null }, "replace");
    wanted.current = null;
    if (id) requestAnimationFrame(() => linkRefs.current.get(id)?.focus({ preventScroll: true }));
  }, [go, state]);

  const move = useCallback(
    (step: 1 | -1) => {
      if (visible.length === 0) return;
      const current = cursor ?? visible.findIndex((r) => r.id === state.account);
      const next = current < 0 ? (step === 1 ? 0 : visible.length - 1) : Math.min(visible.length - 1, Math.max(0, current + step));
      setCursor(next);
      const target = visible[next];
      linkRefs.current.get(target.id)?.focus();
      linkRefs.current.get(target.id)?.scrollIntoView({ block: "nearest" });
      // Fiche ouverte : elle suit la ligne, sans voler le focus.
      if (state.account && target.id !== state.account) open(target.id, "keep-focus");
    },
    [cursor, visible, state.account, open],
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape" && state.account) {
        e.preventDefault();
        close();
        return;
      }
      if (typing(e.target)) return;
      if (e.key === "j") {
        e.preventDefault();
        move(1);
      } else if (e.key === "k") {
        e.preventDefault();
        move(-1);
      } else if (e.key === "Enter" && cursor !== null && visible[cursor] && (e.target as HTMLElement | null)?.tagName !== "A" && (e.target as HTMLElement | null)?.tagName !== "BUTTON") {
        e.preventDefault();
        open(visible[cursor].id, "focus-panel");
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [state.account, close, move, open, cursor, visible]);

  function sortBy(key: SortKey) {
    const dir = state.sort.key === key ? (state.sort.dir === "asc" ? "desc" : "asc") : defaultDir(key);
    go({ ...state, sort: { key, dir } }, "replace");
    setCursor(null);
  }

  function onRowLink(e: React.MouseEvent<HTMLAnchorElement>, id: string) {
    // Cmd/Ctrl/Maj-clic, clic du milieu : la fiche s'ouvre ailleurs, par son adresse.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    open(id, "focus-panel");
  }

  const empty =
    rows.length === 0
      ? "Aucun compte pour l’instant : chaque inscription s’ajoute ici."
      : visible.length === 0
        ? query.trim()
          ? `Aucune adresse ne contient « ${query.trim()} » dans cette vue.`
          : "Aucun compte dans cette vue."
        : null;

  return (
    <div className="acc" data-panel={accountId ? "open" : undefined}>
      <div className="acc-main">
        <p className="acc-totals">
          {parts.map((p, i) => (
            <span key={p.text} className={p.tone ? `is-${p.tone}` : undefined}>
              {i > 0 ? <span className="acc-dot" aria-hidden="true">·</span> : null}
              {p.text}
            </span>
          ))}
          {moneyKnown ? null : <span className="acc-totals-note">Le revenu par compte n’est pas encore lisible ici.</span>}
        </p>

        <div className="acc-bar">
          <nav className="acc-views" aria-label="Vues">
            {ACCOUNT_VIEWS.map((v) => (
              <a
                key={v.key}
                href={registryHref({ ...state, view: v.key, account: null })}
                className="acc-view"
                aria-current={state.view === v.key ? "true" : undefined}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                  e.preventDefault();
                  go({ ...state, view: v.key }, "replace");
                  setCursor(null);
                }}
              >
                {v.label}
                <span className="acc-view-n">{counts[v.key]}</span>
              </a>
            ))}
          </nav>
          <label className="acc-search">
            <span className="sr-only">Chercher une adresse</span>
            <input
              type="search"
              className="field-in"
              placeholder="Chercher une adresse"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setCursor(null);
              }}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
        </div>

        <div className="acc-sortbar" role="group" aria-label="Trier par">
          {COLUMNS.map((c) => (
            <button
              key={c.key}
              type="button"
              className="acc-sortbtn"
              aria-pressed={state.sort.key === c.key}
              onClick={() => sortBy(c.key)}
            >
              {c.label}
              {state.sort.key === c.key ? <span aria-hidden="true">{state.sort.dir === "asc" ? " ↑" : " ↓"}</span> : null}
            </button>
          ))}
        </div>

        {empty ? (
          <p className="acc-empty">{empty}</p>
        ) : (
          <table className="acc-table">
            <caption className="sr-only">
              Comptes, {visible.length} ligne{visible.length > 1 ? "s" : ""}. Entrée ouvre la fiche.
            </caption>
            <thead>
              <tr>
                {COLUMNS.map((c) => {
                  const active = state.sort.key === c.key;
                  return (
                    <th
                      key={c.key}
                      scope="col"
                      className={`acc-col-${c.key}${c.num ? " num" : ""}`}
                      aria-sort={active ? (state.sort.dir === "asc" ? "ascending" : "descending") : undefined}
                    >
                      <button type="button" className="acc-sort" onClick={() => sortBy(c.key)}>
                        {c.label}
                        <span className="acc-sort-dir" aria-hidden="true">
                          {active ? (state.sort.dir === "asc" ? "↑" : "↓") : ""}
                        </span>
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {visible.map((r, i) => {
                // « Paiement refusé » est déjà dit, en rouge, par la colonne Abonnement : le signal montre la suite.
                const shown = r.signals.filter((s) => s.key !== "payment");
                const top = shown[0];
                return (
                  <tr
                    key={r.id}
                    className={`acc-row${cursor === i ? " is-cursor" : ""}`}
                    aria-current={r.id === accountId ? "true" : undefined}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest("a, button")) return;
                      setCursor(i);
                      open(r.id, "focus-panel");
                    }}
                  >
                    <th scope="row" className="acc-col-adresse">
                      <a
                        ref={(el) => {
                          if (el) linkRefs.current.set(r.id, el);
                          else linkRefs.current.delete(r.id);
                        }}
                        href={registryHref({ ...state, account: r.id })}
                        className="acc-link"
                        onClick={(e) => {
                          setCursor(i);
                          onRowLink(e, r.id);
                        }}
                        onFocus={() => setCursor(i)}
                      >
                        {r.email ?? "Compte sans adresse"}
                      </a>
                    </th>
                    <td className="acc-col-abonnement">
                      <span className={`acc-state is-${r.subscription.tone}`}>{r.subscription.label}</span>
                    </td>
                    <td className="acc-col-activite">
                      <time dateTime={r.lastActivity ?? undefined} title={r.lastActivity ? formatDateTime(r.lastActivity) : undefined}>
                        {ago(r.lastActivity, nowDate)}
                      </time>
                    </td>
                    <td className="acc-col-ia num">
                      <span className="acc-m-label">IA </span>
                      {r.costCents === 0 ? <span className="acc-quiet">0 €</span> : eur(r.costCents)}
                    </td>
                    <td className="acc-col-revenu num">
                      <span className="acc-m-label">revenu </span>
                      {r.revenueCents === null ? <span className="acc-quiet">—</span> : r.revenueCents === 0 ? <span className="acc-quiet">0 €</span> : eur(r.revenueCents)}
                    </td>
                    <td className="acc-col-signal">
                      {top ? (
                        <span className={`acc-signal is-${top.tone}`} title={shown.map((s) => s.label).join(" · ")}>
                          {top.label}
                          {shown.length > 1 ? <span className="acc-signal-more"> +{shown.length - 1}</span> : null}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <p className="acc-keys" aria-hidden="true">
          <kbd>j</kbd> <kbd>k</kbd> pour parcourir · <kbd>Entrée</kbd> ouvre la fiche · <kbd>Échap</kbd> la ferme
        </p>

        <details className="acc-journal">
          <summary>
            Journal <span className="acc-view-n">{journal.length}</span>
          </summary>
          {journal.length === 0 ? (
            <p className="acc-empty">Rien pour l’instant : chaque action sur un compte s’inscrit ici.</p>
          ) : (
            <ol>
              {journal.map((j) => (
                <li key={j.key}>
                  <time dateTime={j.at} title={formatDateTime(j.at)}>
                    {ago(j.at, nowDate)}
                  </time>
                  <span>{j.text}</span>
                  {j.target?.href ? (
                    <a
                      href={j.target.href}
                      onClick={(e) => {
                        const id = new URL(j.target!.href!, window.location.origin).searchParams.get("compte");
                        if (!id || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                        e.preventDefault();
                        open(id, "focus-panel");
                      }}
                    >
                      {j.target.label}
                    </a>
                  ) : j.target ? (
                    <span className="acc-quiet">{j.target.label}</span>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
          <p className="acc-journal-all">
            <Link href={ADMIN_HREF.journal}>Tout le journal</Link>
          </p>
        </details>
      </div>

      {accountId ? (
        <>
          <div className="acc-scrim" aria-hidden="true" onClick={close} />
          <AccountPanelView
            key="panel"
            row={row}
            panel={panel ?? null}
            loading={panel === undefined && failed?.id !== accountId}
            now={nowDate}
            error={failed?.id === accountId ? failed.message : null}
            billing={billing}
            titleRef={titleRef}
            onClose={close}
            onRetry={() => fetchPanel(accountId)}
            onChanged={() => fetchPanel(accountId)}
            onDeleted={() => {
              go({ ...state, account: null }, "replace");
              wanted.current = null;
            }}
          />
        </>
      ) : null}
    </div>
  );
}
