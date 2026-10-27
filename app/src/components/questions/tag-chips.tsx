/**
 * Les compétences d'une question, en lecture. Une compétence PROPOSÉE par une règle a un bord
 * pointillé et dit pourquoi (survol, lecteur d'écran) ; une compétence gardée ou posée par la
 * personne a un bord plein. Jamais une proposition montrée comme sûre.
 */
import type { QuestionTag } from "@/lib/questions/model";

/** `mine` : les compétences du profil candidat, soulignées d'un bord accent (le skill set de la personne). */
export function TagChips({ tags, max, mine }: { tags: QuestionTag[]; max?: number; mine?: ReadonlySet<string> }) {
  const shown = max ? tags.slice(0, max) : tags;
  const more = tags.length - shown.length;
  return (
    <span className="ivq-tags">
      {shown.map((t) => (
        <span
          key={t.key}
          className={`ivq-tag${t.origin === "rule" ? " proposed" : ""}${mine?.has(t.key) ? " mine" : ""}`}
          title={t.origin === "rule" && t.reason ? `Proposée : ${t.reason}` : undefined}
        >
          {t.label}
          {mine?.has(t.key) ? <span className="sr-only"> (de ton profil)</span> : null}
          {t.origin === "rule" ? <span className="sr-only"> (proposée : {t.reason})</span> : null}
        </span>
      ))}
      {more > 0 ? <span className="ivq-tag more">+{more}</span> : null}
    </span>
  );
}
