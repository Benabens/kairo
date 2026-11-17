/**
 * Préparation d'une firme › Tes ajouts : ce que la personne a ajouté à la fiche depuis Claude
 * (`noter_preparation`, migration 221), par tour. Privé, jamais le catalogue de Kairo :
 * « Vérifié » seulement quand la source est sur un domaine officiel de la fiche, sinon
 * « d'après des retours de candidats ».
 */
import { formatDateFull } from "@/lib/format";
import type { PrepEntry } from "@/lib/prep/actions";
import { Icon } from "@/components/ui/icons";

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function MyEntries({ entries, companyName, roundTitles }: { entries: PrepEntry[]; companyName: string; roundTitles: Map<string, string> }) {
  if (!entries.length) return null;
  return (
    <section className="dcard" aria-labelledby="mine-h">
      <div className="dcard-head">
        <Icon name="note" size={16} className="dcard-ico" />
        <h2 id="mine-h">Tes ajouts</h2>
        <span className="dcount">{entries.length}</span>
        <span className="hint iv-push">privés, pas le catalogue de Kairo</span>
      </div>
      <ul className="iv-pad prep-mine">
        {entries.map((e) => (
          <li key={e.id}>
            <p className="prep-mine-h">
              <b>{roundTitles.get(e.roundSlug) ?? e.roundTitle}</b>
              {roundTitles.has(e.roundSlug) ? null : <span className="hint"> · tour nouveau</span>}
              {e.reliability === "official" ? (
                <span className="lv lv-official lv-inline">
                  <Icon name="check" size={13} /> Vérifié · source officielle
                </span>
              ) : (
                <span className="lv lv-candidates lv-inline">D&apos;après des retours de candidats</span>
              )}
            </p>
            <p className="iv-prose">{e.summary}</p>
            {e.sourceUrl || e.quote ? (
              <p className="prep-mine-src">
                {e.quote ? <q>{e.quote}</q> : null}
                {e.sourceUrl ? (
                  <a href={e.sourceUrl} target="_blank" rel="noopener noreferrer">
                    {e.sourceLabel ?? host(e.sourceUrl)}
                    <Icon name="external" size={12} />
                  </a>
                ) : null}
                {e.checkedOn ? <span> · lu le {formatDateFull(`${e.checkedOn}T12:00:00Z`)}</span> : null}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="prep-foot iv-pad-x">
        Pour ajouter ou corriger un tour de {companyName}, dis-le à Claude : « note pour {companyName} que le test en ligne dure 90 minutes,
        source : … ».
      </p>
    </section>
  );
}
