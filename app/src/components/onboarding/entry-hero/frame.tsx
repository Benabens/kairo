import type { ReactNode, Ref } from "react";
import { KairoLockup } from "@/components/shell/brand";
import { ENTRY_PROMISE_MATIN, ENTRY_STEPS, ENTRY_TITLE, stepOf, type EntryStage } from "./copy";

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

/** Connexion, options 1, 3 et 4 : la carte en verre à gauche, le titre à droite, un fond plein écran (`children`). */
export function VerreFrame({ bg, live, copyRef, children }: { bg: string; live?: boolean; copyRef?: Ref<HTMLDivElement>; children: ReactNode }) {
  return (
    <div className="eh eh-verre" data-bg={bg} data-live={live ? "" : undefined}>
      {children}
      <EntryHead stage="login" />
      <div className="eh-copy" ref={copyRef}>
        <EntryTitle />
        <p className="eh-promise">{ENTRY_PROMISE_MATIN}</p>
      </div>
    </div>
  );
}
