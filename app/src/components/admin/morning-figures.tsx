import type { Figure } from "@/lib/admin/morning";

/** Les quatre chiffres du matin et leur variation sur 30 jours ; la définition au survol du libellé. */
export function MorningFigures({ figures }: { figures: Figure[] }) {
  return (
    <section className="adm-am-sect" aria-labelledby="adm-figures-h">
      <div className="adm-am-head">
        <h2 id="adm-figures-h">Les chiffres</h2>
        <span>variation sur 30 jours</span>
      </div>
      <dl className="adm-nums">
        {figures.map((f) => (
          <div key={f.key} className={f.tone === "none" ? undefined : `is-${f.tone}`}>
            <dt>
              <span className="adm-def" title={f.definition}>
                {f.label}
              </span>
              <span className="sr-only">. {f.definition}</span>
            </dt>
            <dd className="adm-num">
              {f.value}
              {f.of ? <span className="adm-num-of"> {f.of}</span> : null}
            </dd>
            <dd className="adm-num-sub">{f.sub}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
