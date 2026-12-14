import type { ReactNode } from "react";
import { eur, type Unread } from "@/lib/admin/admin-core";
import { AccountLink } from "./account-link";
import { AdminState, UnreadNote } from "./block-state";
import { payingSources, type FailedRow, type GiftRow, type MoneyFigure, type RenewalRow, type SourceRow } from "@/lib/admin/money";

const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Zurich" });
const day = (iso: string): string => DAY.format(new Date(iso));

/** Les noms derrière un nombre (247) : de quoi dire qu'ils ne sont pas encore en base, ou pas lus cette fois. */
export const DETAIL = { what: "Le détail par compte", participle: "lu" } as const;

/** Les cinq chiffres de tête ; la définition exacte au survol du libellé (et lue aux lecteurs d'écran). */
export function MoneyFigures({ figures }: { figures: MoneyFigure[] }) {
  return (
    <dl className="adm-nums adm-nums-5">
      {figures.map((f) => (
        <div key={f.key} className={f.tone === "none" ? undefined : `is-${f.tone}`}>
          <dt>
            <span className="adm-def" title={f.definition}>
              {f.label}
            </span>
            <span className="sr-only">. {f.definition}</span>
          </dt>
          <dd className="adm-num">{f.value}</dd>
          <dd className="adm-num-sub">{f.sub}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Une liste courte à filets : le compte à gauche, le fait (date, montant) à droite. Le nombre du titre vient
 * des noms s'ils sont lus, sinon de la vue d'ensemble (`count`), sinon il n'est pas dit (`null`) : un nombre
 * qu'on n'a pas lu ne s'affiche jamais à zéro.
 */
function NamedList<T>({
  id,
  title,
  rows,
  count,
  unread,
  said,
  tone,
  empty,
  children,
}: {
  id: string;
  title: string;
  rows: T[] | null;
  count: number | null;
  unread: Unread;
  said?: boolean;
  tone?: "warn" | "fail";
  empty: string;
  children: (rows: T[]) => ReactNode;
}) {
  const n = rows ? rows.length : count;
  return (
    <section className="adm-named" aria-labelledby={id}>
      <h3 id={id}>
        {title} {n === null ? null : <span className={n > 0 && tone ? `adm-named-n is-${tone}` : "adm-named-n"}>{n}</span>}
      </h3>
      {n === 0 ? (
        <AdminState kind="empty">{empty}</AdminState>
      ) : rows ? (
        children(rows)
      ) : said ? null : (
        <UnreadNote state={unread} {...DETAIL} />
      )}
    </section>
  );
}

interface ListProps<T> {
  rows: T[] | null;
  /** Le nombre lu dans la vue d'ensemble ; `null` si elle n'a pas pu être lue. */
  count: number | null;
  unread: Unread;
  /** La section a déjà dit, une fois, que les noms n'ont pas pu être lus : le bloc garde son titre et son nombre. */
  said?: boolean;
}

export function FailedList({ rows, count, unread, said }: ListProps<FailedRow>) {
  return (
    <NamedList id="adm-failed" title="Paiements refusés" rows={rows} count={count} unread={unread} said={said} tone="fail" empty="Aucun paiement refusé.">
      {(list) => (
        <ul className="adm-rows">
          {list.map((r) => (
            <li key={r.userId}>
              <AccountLink id={r.userId} email={r.email} />
              <span className="adm-rows-fact">{r.shareCents ? `${eur(r.shareCents)} par mois` : "—"}</span>
            </li>
          ))}
        </ul>
      )}
    </NamedList>
  );
}

export function RenewalList({ rows, count, unread, said }: ListProps<RenewalRow>) {
  return (
    <NamedList
      id="adm-renewals"
      title="Renouvellements annuels sous 30 jours"
      rows={rows}
      count={count}
      unread={unread}
      said={said}
      empty="Aucun abonnement annuel à renouveler d’ici 30 jours."
    >
      {(list) => (
        <ul className="adm-rows">
          {list.map((r) => (
            <li key={r.userId}>
              <AccountLink id={r.userId} email={r.email} />
              <span className="adm-rows-fact">
                <time dateTime={r.renewsAt}>{day(r.renewsAt)}</time> · {eur(r.amountCents)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </NamedList>
  );
}

const HOW: Record<GiftRow["how"], string> = { gift: "mois offerts", trial: "essai", discount: "remise totale" };

export function GiftList({ rows, count, unread, said }: ListProps<GiftRow>) {
  return (
    <NamedList id="adm-gifts" title="Offerts" rows={rows} count={count} unread={unread} said={said} empty="Aucun compte offert.">
      {(list) => (
        <ul className="adm-rows">
          {list.map((r) => (
            <li key={r.userId}>
              <AccountLink id={r.userId} email={r.email} />
              <span className="adm-rows-fact">
                {HOW[r.how]} ·{" "}
                {r.endsAt ? (
                  <>
                    jusqu’au <time dateTime={r.endsAt}>{day(r.endsAt)}</time>
                  </>
                ) : (
                  "sans date de fin"
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </NamedList>
  );
}

/** D'où viennent les abonnés payants (première visite avant l'inscription). */
export function SourcesTable({ rows }: { rows: SourceRow[] }) {
  const sources = payingSources(rows);
  if (sources.length === 0) return <AdminState kind="empty">Aucun abonné payant pour l’instant.</AdminState>;
  return (
    <div className="stats-scroll" tabIndex={0} role="region" aria-label="Sources des abonnés payants">
      <table className="stats adm-table adm-mini">
        <thead>
          <tr>
            <th scope="col">Venus par</th>
            <th scope="col" className="num">
              Abonnés
            </th>
            <th scope="col" className="num">
              Revenu mensuel
            </th>
          </tr>
        </thead>
        <tbody>
          {sources.map((s) => (
            <tr key={s.label}>
              <th scope="row">{s.label}</th>
              <td className="num">{s.accounts}</td>
              <td className="num">{eur(s.mrrCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
