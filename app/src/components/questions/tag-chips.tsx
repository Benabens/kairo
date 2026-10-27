/**
 * Les compétences d'une question, en lecture. Une compétence PROPOSÉE par une règle a un bord
 * pointillé et dit pourquoi (survol, lecteur d'écran) ; une compétence gardée ou posée par la
 * personne a un bord plein. Jamais une proposition montrée comme sûre.
 */
import type { QuestionTag } from "@/lib/questions/model";

export function TagChips({ tags, max }: { tags: QuestionTag[]; max?: number }) {
  const shown = max ? tags.slice(0, max) : tags;
  const more = tags.length - shown.length;
  return (
    <span className="ivq-tags">
      {shown.map((t) => (
        <span key={t.key} className={`ivq-tag${t.origin === "rule" ? " proposed" : ""}`} title={t.origin === "rule" && t.reason ? `Proposée : ${t.reason}` : undefined}>
          {t.label}
          {t.origin === "rule" ? <span className="sr-only"> (proposée : {t.reason})</span> : null}
        </span>
      ))}
      {more > 0 ? <span className="ivq-tag more">+{more}</span> : null}
    </span>
  );
}
