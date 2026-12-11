import Link from "next/link";
import type { ReactNode } from "react";
import { eur } from "@/lib/admin/admin-core";
import { ADMIN_HREF } from "@/lib/admin/morning";
import { payingSources, type FailedRow, type GiftRow, type MoneyFigure, type RenewalRow, type SourceRow } from "@/lib/admin/money";

const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Zurich" });
const day = (iso: string): string => DAY.format(new Date(iso));

/** Le texte quand la base ne donne pas encore les noms derrière un nombre. */
export const NO_DETAIL = "Le détail par compte n’est pas encore lisible en base.";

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

function Account({ id, email }: { id: string; email: string | null }) {
  return email ? (
    <Link href={`${ADMIN_HREF.comptes}/${id}`} className="adm-acc">
      {email}
    </Link>
  ) : (
    <span className="adm-quiet">Compte supprimé</span>
  );
}

/** Une liste courte à filets : le compte à gauche, le fait (date, montant) à droite. */
function NamedList({
  id,
  title,
  count,
  tone,
  empty,
  children,
}: {
  id: string;
  title: string;
  count: number;
  tone?: "warn" | "fail";
  empty: string;
  children: ReactNode;
}) {
  return (
    <section className="adm-named" aria-labelledby={id}>
      <h3 id={id}>
        {title} <span className={count > 0 && tone ? `adm-named-n is-${tone}` : "adm-named-n"}>{count}</span>
      </h3>
      {count === 0 ? <p className="adm-quiet">{empty}</p> : children}
    </section>
  );
}

export function FailedList({ rows, count }: { rows: FailedRow[] | null; count: number }) {
  return (
    <NamedList id="adm-failed" title="Paiements refusés" count={rows?.length ?? count} tone="fail" empty="Aucun paiement refusé.">
      {rows ? (
        <ul className="adm-rows">
          {rows.map((r) => (
            <li key={r.userId}>
              <Account id={r.userId} email={r.email} />
              <span className="adm-rows-fact">{r.shareCents ? `${eur(r.shareCents)} par mois` : "—"}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="adm-quiet">{NO_DETAIL}</p>
      )}
    </NamedList>
  );
}

export function RenewalList({ rows, count }: { rows: RenewalRow[] | null; count: number }) {
  return (
    <NamedList id="adm-renewals" title="Renouvellements annuels sous 30 jours" count={rows?.length ?? count} empty="Aucun abonnement annuel à renouveler d’ici 30 jours.">
      {rows ? (
        <ul className="adm-rows">
          {rows.map((r) => (
            <li key={r.userId}>
              <Account id={r.userId} email={r.email} />
              <span className="adm-rows-fact">
                <time dateTime={r.renewsAt}>{day(r.renewsAt)}</time> · {eur(r.amountCents)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="adm-quiet">{NO_DETAIL}</p>
      )}
    </NamedList>
  );
}

const HOW: Record<GiftRow["how"], string> = { gift: "mois offerts", trial: "essai", discount: "remise totale" };

export function GiftList({ rows, count }: { rows: GiftRow[] | null; count: number }) {
  return (
    <NamedList id="adm-gifts" title="Offerts" count={rows?.length ?? count} empty="Aucun compte offert.">
      {rows ? (
        <ul className="adm-rows">
          {rows.map((r) => (
            <li key={r.userId}>
              <Account id={r.userId} email={r.email} />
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
      ) : (
        <p className="adm-quiet">{NO_DETAIL}</p>
      )}
    </NamedList>
  );
}

/** D'où viennent les abonnés payants (première visite avant l'inscription). */
export function SourcesTable({ rows }: { rows: SourceRow[] }) {
  const sources = payingSources(rows);
  if (sources.length === 0) return <p className="adm-quiet">Aucun abonné payant pour l’instant.</p>;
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
