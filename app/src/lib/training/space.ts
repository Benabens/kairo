/**
 * L'espace d'une question (Entretien technique · Entretien fit · Code) — la règle de la base
 * (`interview_exercise_space_rule`, migration 221) recopiée ici, pure. La base pose l'espace à
 * chaque écriture et la personne peut le changer (`space_by = 'person'`) ; l'app ne s'en sert que
 * pour une base sans la 221, et ses tests prouvent qu'elle dit la même chose que la règle SQL.
 */
import type { InterviewKind } from "../interviews/model";
import type { Space } from "./plan";

export interface SpaceInput {
  kind: InterviewKind;
  format: string | null;
  title: string;
  oralPrompt: string | null;
  signature: string | null;
  starterCode: string | null;
  tests: string | null;
}

const ORAL = /question orale|lecture de code|\boral\b/i;
const CODE_FORMAT = /\bcode\b|impl[ée]ment|d[ée]bog|\bdebug|leetcode|hackerrank|codesignal|codility|coderpad/i;
const FIT = new RegExp(
  [
    "introduce yourself|tell me about yourself|pr[ée]sente[- ]toi|parle[- ]moi de toi|skill ?sets?",
    "why (do you want|this|our|us|should we)\\b|pourquoi (nous|cette|ce poste|devrions)",
    "motivation|strengths?|weakness|qualit[ée]s? et d[ée]fauts?|teamwork|travail d.[ée]quipe",
    "conflict|conflit|leadership|tell me about a time|a time (when|you)|raconte[- ]moi une fois",
    "une situation o[uù]|greatest (achievement|challenge)|where do you see yourself|o[uù] te vois[- ]tu",
  ].join("|"),
  "i",
);

const filled = (v: string | null) => Boolean(v && v.trim());

export function spaceOf(q: SpaceInput): Space {
  const format = q.format ?? "";
  if (!ORAL.test(format) && (filled(q.signature) || filled(q.starterCode) || filled(q.tests) || CODE_FORMAT.test(format))) return "code";
  if (q.kind === "behavioral" || FIT.test([q.title, q.format, q.oralPrompt].filter(Boolean).join(" "))) return "fit";
  return "technique";
}
