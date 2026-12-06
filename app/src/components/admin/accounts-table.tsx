"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ago, eur, sourceLabel, STATE_LABELS, STATE_TONES, usd } from "@/lib/admin/admin-core";
import type { Account } from "@/lib/admin/server";

type SortKey = "created" | "seen" | "cost" | "margin" | "scored" | "jobs";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "created", label: "Inscription" },
  { key: "seen", label: "Activité" },
  { key: "cost", label: "Coût IA" },
  { key: "margin", label: "Marge" },
  { key: "scored", label: "Offres notées" },
  { key: "jobs", label: "Travaux à surveiller" },
];

const time = (iso: string | null) => (iso ? new Date(iso).getTime() : 0);

function sortValue(a: Account, key: SortKey): number {
  switch (key) {
    case "created":
      return time(a.created_at);
    case "seen":
      return Math.max(time(a.last_seen_at), time(a.last_sign_in_at));
    case "cost":
      return a.ai_cost_month_usd;
    case "margin":
      // Les marges négatives d'abord : ce sont elles qu'on vient chercher.
      return -(a.marginMonthCents ?? 0);
    case "scored":
      return a.scored_offers;
    case "jobs":
      return a.jobs_failed_14d + a.jobs_stuck * 10;
  }
}

function money(cents: number | null): string {
  return cents === null ? "—" : eur(cents);
}

export function AccountsTable({ accounts, now }: { accounts: Account[]; now: string }) {
  const [sort, setSort] = useState<SortKey>("created");
  const [query, setQuery] = useState("");
  const at = useMemo(() => new Date(now), [now]);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const shown = q ? accounts.filter((a) => (a.email ?? "").toLowerCase().includes(q)) : accounts;
    return [...shown].sort((a, b) => sortValue(b, sort) - sortValue(a, sort));
  }, [accounts, query, sort]);

  return (
    <>
      <div className="adm-tools">
        <label className="adm-search">
          <span className="sr-only">Chercher un compte par adresse</span>
          <input
            className="field-in"
            type="search"
            placeholder="Chercher une adresse"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label className="adm-sort">
          <span>Trier par</span>
          <select className="field-in" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <span className="adm-count" aria-live="polite">
          {rows.length} compte{rows.length > 1 ? "s" : ""}
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="block-empty">{query ? "Aucune adresse ne correspond." : "Aucun compte pour l’instant."}</p>
      ) : (
        <div className="stats-scroll" tabIndex={0} role="region" aria-label="Comptes">
          <table className="stats adm-table adm-accounts">
            <thead>
              <tr>
                <th scope="col">Compte</th>
                <th scope="col">Abonnement</th>
                <th scope="col">Activité</th>
                <th scope="col" className="num">
                  Offres notées
                </th>
                <th scope="col" className="num">
                  Candidatures
                </th>
                <th scope="col" className="num" title="Appels de Claude (MCP) sur 30 jours">
                  Claude 30 j
                </th>
                <th scope="col" className="num">
                  Coût IA
                </th>
                <th scope="col" className="num">
                  Revenu
                </th>
                <th scope="col" className="num">
                  Marge
                </th>
                <th scope="col">Travaux</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const source = sourceLabel(a);
                const seen = a.last_seen_at ?? a.last_sign_in_at;
                return (
                  <tr key={a.user_id}>
                    <th scope="row">
                      <Link href={`/admin/comptes/${a.user_id}`} className="adm-acc">
                        {a.email ?? "compte sans adresse"}
                      </Link>
                      <span className="adm-acc-sub">
                        inscrit {ago(a.created_at, at)}
                        {source ? ` · ${source}` : ""}
                        {a.onboarded_at ? "" : " · accueil non fini"}
                      </span>
                    </th>
                    <td>
                      {a.is_owner ? (
                        <span className="health-mark">Propriétaire</span>
                      ) : (
                        <span className={`health-mark${STATE_TONES[a.state] === "none" ? "" : ` is-${STATE_TONES[a.state]}`}`}>
                          {STATE_LABELS[a.state]}
                        </span>
                      )}
                      {a.blocked_at ? <span className="health-mark is-fail adm-mark-gap">Suspendu</span> : null}
                      {a.interval ? <span className="adm-acc-sub">{a.interval}</span> : null}
                    </td>
                    <td>{seen ? <time dateTime={seen}>{ago(seen, at)}</time> : "jamais"}</td>
                    <td className="num">{a.scored_offers}</td>
                    <td className="num">{a.applications}</td>
                    <td className="num">{a.mcp_calls_30d}</td>
                    <td className="num">{usd(a.ai_cost_month_usd)}</td>
                    <td className="num">{money(a.revenueMonthCents)}</td>
                    <td className={`num${(a.marginMonthCents ?? 0) < 0 ? " adm-neg" : ""}`}>{money(a.marginMonthCents)}</td>
                    <td>
                      {a.jobs_stuck ? <span className="health-mark is-warn">{a.jobs_stuck} bloqué{a.jobs_stuck > 1 ? "s" : ""}</span> : null}
                      {a.jobs_failed_14d ? (
                        <span className="health-mark is-fail adm-mark-gap">
                          {a.jobs_failed_14d} en échec
                        </span>
                      ) : null}
                      {!a.jobs_stuck && !a.jobs_failed_14d ? <span className="adm-quiet">—</span> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
