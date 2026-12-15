import { KairoLockup } from "@/components/shell/brand";
import { ENTRY_STEPS, ENTRY_TITLE, stepOf, type EntryStage } from "./copy";

/** L'en-tête des deux pages : le logo, l'étape. */
export function EntryHead({ stage }: { stage: EntryStage }) {
  const now = stepOf(stage);
  return (
    <header className="eh-head">
      <KairoLockup height={22} />
      <p className="eh-step">
        Étape {now + 1} sur {ENTRY_STEPS.length}
        <span aria-hidden="true"> · </span>
        {ENTRY_STEPS[now]}
      </p>
    </header>
  );
}

/** Le titre, sur deux lignes tenues. */
export function EntryTitle() {
  return (
    <p className="eh-title">
      {ENTRY_TITLE[0]}
      <br />
      {ENTRY_TITLE[1]}
    </p>
  );
}
