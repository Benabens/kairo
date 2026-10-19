/**
 * Les niveaux de fiabilité, jamais confondus : un mot, une icône et une forme différents.
 *   Vérifié · source officielle — Vérifié · tu l'as passé (privé) — Non officiel · d'après des retours de candidats.
 */
import { formatDateFull } from "@/lib/format";
import type { Standing } from "@/lib/prep/logic";
import type { Source } from "@/lib/prep/types";
import { Icon } from "@/components/ui/icons";

const day = (iso: string) => formatDateFull(`${iso.slice(0, 10)}T12:00:00Z`);

export function LevelBadge({ standing }: { standing: Standing }) {
  if (standing.level === "passed") {
    return (
      <span className="lv lv-passed">
        <Icon name="check" size={13} /> Vérifié · tu l&apos;as passé le {day(standing.heldOn)}
      </span>
    );
  }
  if (standing.level === "official") {
    return (
      <span className="lv lv-official">
        <Icon name="check" size={13} /> Vérifié · source officielle
      </span>
    );
  }
  return (
    <span className="lv lv-candidates">
      <Icon name="users" size={13} /> Non officiel · d&apos;après des retours de candidats
    </span>
  );
}

/** Les sources d'une affirmation, en liens courts avec leur date de lecture. */
export function SourceLinks({ sources, empty = "Aucune source publique trouvée." }: { sources: Source[]; empty?: string | null }) {
  if (sources.length === 0) return empty ? <span className="src-none">{empty}</span> : null;
  return (
    <span className="src-list">
      {sources.map((s) => (
        <a key={`${s.url}-${s.label}`} className="src" href={s.url} target="_blank" rel="noopener noreferrer" title={s.quote ? `« ${s.quote} »` : undefined}>
          {s.label}
          <span className="src-day"> · lu le {day(s.checkedOn)}</span>
          <span className="sr-only"> (nouvel onglet)</span>
        </a>
      ))}
    </span>
  );
}

/** Les citations qui prouvent ce qui est affiché, repliées. */
export function Quotes({ sources }: { sources: Source[] }) {
  const quoted = sources.filter((s, i, all) => s.quote && all.findIndex((x) => x.url === s.url && x.quote === s.quote) === i);
  if (quoted.length === 0) return null;
  return (
    <details className="src-quotes">
      <summary>Voir les citations ({quoted.length})</summary>
      {quoted.map((s) => (
        <blockquote key={`${s.url}-${s.quote}`} className="r-quote">
          « {s.quote} » <cite>— {s.label}</cite>
        </blockquote>
      ))}
    </details>
  );
}
