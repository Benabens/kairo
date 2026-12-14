"use client";

/**
 * Comptes : le registre (liste dense, vues, tri, recherche) et la fiche en panneau latéral. Tout
 * l'état vit dans l'adresse (`?vue=`, `?tri=`, `?sens=`, `?compte=`), écrite par `history` (Next la
 * suit sans recharger la page) ; la fiche ouverte depuis la liste se lit par une action serveur, en
 * deux appels, et reste en mémoire le temps de la page. Clavier : j / k, Entrée, Échap.
 */
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { ago, eur, unreadLine, type ReadKind } from "@/lib/admin/admin-core";
import {
  ACCOUNT_COLUMNS,
  ACCOUNT_VIEWS,
  defaultDir,
  filterView,
  readRegistryParams,
  registryHref,
  registryTotals,
  sortRows,
  totalsParts,
  registryEmpty,
  viewCounts,
  type AccountPanel,
  type RegistryRow,
  type RegistryState,
  type SortKey,
} from "@/lib/admin/accounts";
import { ADMIN_HREF } from "@/lib/admin/nav";
import { formatDateTime } from "@/lib/format";
import { readAccountPanelAction } from "@/app/admin/comptes/actions";
import { AccountPanelView } from "./account-panel";
import { AdminState } from "./block-state";


/** Touche tapée dans un champ : j / k / Entrée lui reviennent. */
function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

export function AccountsRegistry({
  rows,
  now,
  money,
  initialPanel,
  billing,
}: {
  rows: RegistryRow[];
  now: string;
  /** L'argent par compte : lu, absent de cette base, ou illisible cette fois (revenu « — » dans les deux cas). */
  money: ReadKind;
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

  const counts = useMemo(() => viewCounts(rows, nowDate, money), [rows, nowDate, money]);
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

  // Venue avec la page, la fiche est là sans entrée ; fermée une fois, les suivantes glissent.
  const [still, setStill] = useState(accountId !== null);
  if (still && !accountId) setStill(false);

  // Fermée à la souris, elle reste à l'écran le temps de sa sortie (CSS, `data-leaving`). Au clavier et en
  // mouvement réduit, aucune sortie n'est en cours : elle est retirée avant l'image suivante.
  const [closedId, setClosedId] = useState<string | null>(null);
  const leaving = !accountId && closedId !== null;
  const asideRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!leaving) return;
    let on = true;
    const gone = () => {
      if (on) setClosedId(null);
    };
    const exit = asideRef.current?.getAnimations() ?? [];
    if (exit.length === 0) gone();
    else void Promise.allSettled(exit.map((a) => a.finished)).then(gone);
    return () => {
      on = false;
    };
  }, [leaving]);

  const shownId = accountId ?? closedId;
  const cached = shownId ? cache[shownId] : undefined;
  const fromPage = initialPanel && initialPanel.id === shownId ? initialPanel : undefined;
  const panel = fromPage && (!cached || fromPage.loadedAt >= cached.loadedAt) ? fromPage : cached;
  const row = shownId ? (rows.find((r) => r.id === shownId) ?? null) : null;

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
      setClosedId(null);
      go({ ...state, account: id }, state.account ? "replace" : "push");
    },
    [go, state],
  );

  /** `pointer` : fermée à la souris ou au doigt, elle a droit à sa sortie ; au clavier, jamais. */
  const close = useCallback((pointer = false) => {
    const id = state.account;
    setClosedId(pointer ? id : null);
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

  const empty = registryEmpty({ total: rows.length, shown: visible.length, query, view: state.view, money });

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
          {money === "read" ? null : (
            <span className="acc-totals-note" data-state={money}>
              {unreadLine(money, "Le revenu par compte", "lu")}
            </span>
          )}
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
                <span className="acc-view-n">
                  {counts[v.key] ?? (
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">{money === "failed" ? "pas lu" : "pas encore lisible"}</span>
                    </>
                  )}
                </span>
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

        {/* Le tri (au téléphone) range des lignes : une vue sans ligne ne le montre pas. */}
        {empty ? null : (
          <div className="acc-sortbar" role="group" aria-label="Trier par">
            {ACCOUNT_COLUMNS.map((c) => (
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
        )}

        {empty ? (
          <AdminState kind={empty.kind}>{empty.text}</AdminState>
        ) : (
          <table className="acc-table">
            <caption className="sr-only">
              Comptes, {visible.length} ligne{visible.length > 1 ? "s" : ""}. Entrée ouvre la fiche.
            </caption>
            <thead>
              <tr>
                {ACCOUNT_COLUMNS.map((c) => {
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
        {/* Les touches parcourent des lignes : sans ligne (vue vide, marge inconnue), rien à en dire. */}
        {visible.length > 0 ? (
          <p className="acc-keys" aria-hidden="true">
            <kbd>j</kbd> <kbd>k</kbd> pour parcourir · <kbd>Entrée</kbd> ouvre la fiche · <kbd>Échap</kbd> la ferme
          </p>
        ) : null}

        <p className="acc-journal-all">
          <Link href={ADMIN_HREF.journal}>Journal des gestes</Link>
        </p>
      </div>

      {shownId ? (
        <>
          {leaving ? null : <div className="acc-scrim" aria-hidden="true" onClick={() => close(true)} />}
          <AccountPanelView
            key="panel"
            row={row}
            panel={panel ?? null}
            loading={panel === undefined && failed?.id !== shownId}
            now={nowDate}
            error={failed?.id === shownId ? failed.message : null}
            billing={billing}
            titleRef={titleRef}
            asideRef={asideRef}
            still={still}
            leaving={leaving}
            onClose={(e) => close(e.detail > 0)}
            onRetry={() => fetchPanel(shownId)}
            onChanged={() => fetchPanel(shownId)}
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
