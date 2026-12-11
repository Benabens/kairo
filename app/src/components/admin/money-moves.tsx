"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { eur } from "@/lib/admin/admin-core";
import { ADMIN_HREF } from "@/lib/admin/morning";
import type { MovementGroup } from "@/lib/admin/money";

const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Zurich" });
const signed = (cents: number): string => (cents === 0 ? eur(0) : `${cents < 0 ? "−" : "+"}${eur(Math.abs(cents))}`);

/**
 * « Ce qui a changé » sur 30 jours : cinq lignes fixes ; chacune déplie les comptes concernés, avec
 * un lien vers leur fiche (un compte supprimé depuis reste nommé comme tel, sans lien).
 */
export function MoneyMoves({ groups, total }: { groups: MovementGroup[]; total: { accounts: number; deltaCents: number } }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (m: string) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(m)) next.delete(m);
      else next.add(m);
      return next;
    });

  return (
    <div className="stats-scroll" tabIndex={0} role="region" aria-label="Ce qui a changé sur 30 jours">
      <table className="stats adm-table adm-moves">
        <thead>
          <tr>
            <th scope="col">Mouvement</th>
            <th scope="col" className="num">
              Comptes
            </th>
            <th scope="col" className="num">
              Revenu mensuel
            </th>
            <th scope="col">
              <span className="sr-only">Détail</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const isOpen = open.has(g.movement);
            const panel = `adm-moves-${g.movement}`;
            return (
              <Fragment key={g.movement}>
                <tr className={g.accounts === 0 ? "is-empty" : undefined}>
                  <th scope="row">{g.label}</th>
                  <td className="num">{g.accounts}</td>
                  <td className="num">{g.accounts === 0 ? <span className="adm-quiet">—</span> : signed(g.deltaCents)}</td>
                  <td className="adm-act-cell">
                    {g.accounts > 0 ? (
                      <button
                        type="button"
                        className="adm-moves-btn"
                        aria-expanded={isOpen}
                        aria-controls={panel}
                        onClick={() => toggle(g.movement)}
                      >
                        {isOpen ? "Masquer" : "Voir les comptes"}
                        <span className="sr-only"> : {g.label.toLowerCase()}</span>
                      </button>
                    ) : null}
                  </td>
                </tr>
                {g.accounts > 0 ? (
                  <tr id={panel} hidden={!isOpen} className="adm-moves-panel">
                    <td colSpan={4}>
                      <ul>
                        {g.items.map((it) => (
                          <li key={it.accountId}>
                            {it.email ? (
                              <Link href={`${ADMIN_HREF.comptes}/${it.accountId}`} className="adm-acc">
                                {it.email}
                              </Link>
                            ) : (
                              <span className="adm-quiet">Compte supprimé</span>
                            )}
                            <time dateTime={it.at}>{DAY.format(new Date(it.at))}</time>
                            <span className="adm-moves-delta">{signed(it.deltaCents)}</span>
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Au total</th>
            <td className="num">{total.accounts}</td>
            <td className="num">{signed(total.deltaCents)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
