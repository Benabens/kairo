import { ENTRY_STEPS, stepOf, type EntryStage } from "./copy";

/** Les quatre temps du parcours, l'étape en cours marquée. Chaque direction les habille. */
export function HeroSteps({ stage, className }: { stage: EntryStage; className?: string }) {
  const now = stepOf(stage);
  return (
    <ol className={`eh-steps ${className ?? ""}`} aria-label="Ce qui t'attend">
      {ENTRY_STEPS.map((label, i) => (
        <li
          key={label}
          data-state={i < now ? "done" : i === now ? "now" : "next"}
          aria-current={i === now ? "step" : undefined}
        >
          <b>{i + 1}</b>
          <span>{label}</span>
        </li>
      ))}
    </ol>
  );
}
