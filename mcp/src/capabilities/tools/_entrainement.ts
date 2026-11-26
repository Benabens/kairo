/**
 * Aide commune aux outils de l'entraînement (`prochaine_question`, `noter_reponse`, `ou_j_en_suis`)
 * — fichier privé du dossier (`_*.ts` : jamais chargé comme capacité). La vue d'une question, telle
 * que le modèle la lit pour la poser à l'oral puis juger la réponse.
 */
import { z } from "zod";
import {
  companyLabel,
  GRADE_LABELS,
  itemState,
  type Level,
  realByKey,
  SPACE_LABELS,
  type Space,
  subjectLabel,
  type TrainingData,
  type TrainingItem,
} from "../../kairo/entrainement.js";
import { personText } from "../../kairo/ressources.js";
import { inline } from "../../kairo/tiers.js";

export const espaceArg = z
  .enum(["technique", "fit", "code"])
  .describe("Espace : technique (concepts, probas, system design, projets), fit (comportemental, motivation), code (exercices à coder).");

export const competenceArg = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .describe("Une compétence ou un projet, nommé comme la personne le nomme (« RAG », « Fit / comportemental », « Kairo »).");

export const LEVEL_LABELS: Record<Level, string> = { new: "nouvelle", learning: "en cours", mastered: "maîtrisée", weak: "faible" };

const source = z.object({ libelle: z.string(), url: z.string(), lu_le: z.string(), citation: z.string() });

export const questionOut = z.object({
  cle: z.string().describe("À passer tel quel à `noter_reponse` (jamais montré à la personne)."),
  espace: espaceArg,
  espace_libelle: z.string(),
  origine: z
    .enum(["mes entretiens", "vue en vrai"])
    .describe("mes entretiens = une question que la personne a eue ; vue en vrai = catalogue sourcé de Kairo."),
  titre: z.string(),
  resume: z.string().nullable(),
  enonce: z.string().nullable(),
  consignes: z.array(z.string()),
  a_travailler: z.array(z.string()),
  question_orale: z.string().nullable(),
  signature: z.string().nullable(),
  format: z.string().nullable(),
  difficulte: z.string().nullable(),
  competences: z.array(z.string()),
  entretien: z.string().nullable().describe("L'entretien où la personne l'a eue (« Entreprise — type du AAAA-MM-JJ »)."),
  vue_chez: z
    .array(z.object({ entreprise: z.string(), contexte: z.string().nullable(), source }))
    .describe("Question vue en vrai : chez qui, d'après quelle source (citation de la page, date de lecture)."),
  plateforme: z.object({ libelle: z.string(), url: z.string() }).nullable().describe("Où lire l'énoncé complet et s'exercer."),
  derniere_note: z
    .object({ note: z.number().int(), libelle: z.string(), le: z.string(), passages: z.number().int(), retour_le: z.string() })
    .nullable(),
  etat: z.string().describe("nouvelle · en cours · maîtrisée · faible."),
});
export type QuestionOut = z.input<typeof questionOut>;

const DIFF: Record<string, string> = { easy: "facile", medium: "moyenne", hard: "difficile" };
const KIND: Record<string, string> = {
  online_test: "test en ligne",
  phone_screen: "présélection",
  technical: "technique",
  behavioral: "comportemental",
  case_study: "étude de cas",
  final_round: "tour final",
  other: "entretien",
};

export function questionView(item: TrainingItem, data: TrainingData): QuestionOut {
  const last = item.last;
  const common = {
    cle: item.key,
    espace: item.space,
    espace_libelle: SPACE_LABELS[item.space],
    competences: item.skills.map((k) => subjectLabel(k, data)),
    derniere_note: last
      ? { note: last.grade, libelle: GRADE_LABELS[last.grade], le: last.on, passages: last.count, retour_le: last.dueOn }
      : null,
    etat: LEVEL_LABELS[itemState(item, data.today).level],
  };
  if (item.source === "mine") {
    const e = data.exercises.get(item.key);
    const iv = e ? data.interviews.get(e.interviewId) : undefined;
    return {
      ...common,
      origine: "mes entretiens",
      titre: inline(e?.title ?? "", 200),
      resume: personText(e?.summary, 1200),
      enonce: personText(e?.statement, 4000),
      consignes: (e?.rules ?? []).map((r) => inline(r, 300)),
      a_travailler: (e?.toPractice ?? []).map((r) => inline(r, 300)),
      question_orale: personText(e?.oralPrompt, 1200),
      signature: personText(e?.signature, 600),
      format: e?.format ? inline(e.format, 120) : null,
      difficulte: e?.difficulty ? (DIFF[e.difficulty] ?? e.difficulty) : null,
      entretien: iv ? `${inline(iv.company, 120)} — ${KIND[iv.kind] ?? "entretien"} du ${iv.heldOn}` : null,
      vue_chez: [],
      plateforme: null,
    };
  }
  const q = realByKey(item.key);
  return {
    ...common,
    origine: "vue en vrai",
    titre: q?.title ?? item.key,
    resume: q?.summary ?? null,
    enonce: null,
    consignes: [],
    a_travailler: [],
    question_orale: null,
    signature: null,
    format: null,
    difficulte: q?.difficulty ? DIFF[q.difficulty] : null,
    entretien: null,
    vue_chez: (q?.seenAt ?? []).map((s) => ({
      entreprise: s.company,
      contexte: s.context ?? null,
      source: { libelle: s.source.label, url: s.source.url, lu_le: s.source.checkedOn, citation: s.source.quote },
    })),
    plateforme: q?.platform ? { libelle: q.platform.label, url: q.platform.url } : null,
  };
}

/** Pourquoi cette question maintenant, dans les mots de la personne. */
export function whyNow(item: TrainingItem, reason: "due" | "new-mine" | "new-real", data: TrainingData): string {
  if (reason === "due" && item.last) {
    const late = Math.round((Date.parse(`${data.today}T00:00:00Z`) - Date.parse(`${item.last.dueOn}T00:00:00Z`)) / 86_400_000);
    return late > 0 ? `à revoir depuis ${late} jour${late > 1 ? "s" : ""}` : "à revoir aujourd'hui";
  }
  if (reason === "new-mine") return "une de tes questions, jamais travaillée";
  const targeted = item.companies.filter((c) => data.targets.includes(c)).map((c) => companyLabel(c, data));
  return targeted.length
    ? `vue en vrai chez ${targeted.join(", ")}, une firme que tu vises`
    : `vue en vrai chez ${item.companies.map((c) => companyLabel(c, data)).join(", ")}`;
}

export const spaceLabel = (s: Space) => SPACE_LABELS[s];
