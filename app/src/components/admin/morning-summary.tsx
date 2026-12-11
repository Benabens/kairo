import type { Summary } from "@/lib/admin/morning";

/** La phrase-relevé : ce qui est rouge d'abord (couleur d'alerte), puis ce qui a bougé depuis hier. */
export function MorningSummary({ summary }: { summary: Summary }) {
  return (
    <p className="adm-reading">
      {summary.alert ? <span className="adm-reading-alert">{summary.alert} </span> : null}
      {summary.parts.map((p, i) => (p.strong ? <strong key={i}>{p.text}</strong> : <span key={i}>{p.text}</span>))}
    </p>
  );
}
