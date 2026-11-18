/**
 * Entrée du relevé du banc des 30 formulaires (`survey.mjs`) : le relevé qu'un remplissage
 * dépose chez Kairo, par le même chemin — l'adaptateur tel que `content.ts` le crée, prêt, puis
 * relevé, puis nettoyé comme le serveur le nettoie (`sanitizeSurvey`). N'est jamais livré dans
 * l'extension.
 */
import { sanitizeSurvey, type Survey } from "@kairo/lib/copilot";
import { createGreenhouseAdapter } from "../src/page/adapters/greenhouse";

export interface BenchSurvey {
  /** Ce que l'adaptateur reconnaît de la page (null : pas un formulaire Greenhouse). */
  stage: string | null;
  jobRef: string | null;
  /** false : le formulaire n'a jamais répondu (pas hydraté). */
  ready: boolean;
  survey: Survey | null;
}

async function survey(): Promise<BenchSurvey> {
  const adapter = createGreenhouseAdapter({ url: new URL(location.href), doc: document });
  const match = adapter.match();
  if (!match || match.stage !== "form") return { stage: match?.stage ?? null, jobRef: match?.jobRef ?? null, ready: false, survey: null };
  const ready = await adapter.ready();
  return { stage: match.stage, jobRef: match.jobRef, ready, survey: ready ? sanitizeSurvey(adapter.survey()) : null };
}

(globalThis as unknown as { __kairoBench?: { survey: typeof survey } }).__kairoBench = { survey };
