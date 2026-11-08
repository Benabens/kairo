import { createHash } from "node:crypto";
import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { type AnnulationRef, annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, stableUuid } from "../../kairo/ecritures.js";
import { interviewById } from "../../kairo/rattachement.js";
import {
  answerCodesOf,
  DEFAULT_ANSWER_LANGUAGE,
  type ExerciseBrief,
  exerciseById,
  exercisesOf,
  insertAnswer,
  mcpImportKey,
  PROSE_LANGUAGE,
  parseAnswer,
} from "../../kairo/saisie.js";
import { inline } from "../../kairo/tiers.js";
import { confirmer, uuidArg } from "./_ecriture.js";
import { interviewLabel, lineCount } from "./_saisie.js";

const sameCode = (a: string, b: string) => a.replace(/\s+$/, "") === b.replace(/\s+$/, "");

export default defineTool({
  name: "ajouter_reponse",
  title: "Garder une réponse à un exercice",
  description:
    "Garde le code d'une réponse (ou une réponse orale en prose, langage « text ») sur un exercice d'un entretien noté dans " +
    "Kairo, comme « Ajouter une réponse » dans sa fiche. L'exercice : `exercice_id` (rendu par `ajouter_exercices`), ou " +
    "`entretien_id` + `numero` (son rang dans la fiche de l'outil `entretien`). Le code est recopié tel quel, jamais réécrit ni " +
    "corrigé ; le même code déjà gardé n'est pas ajouté deux fois. Demande la confirmation avant d'écrire. Le code des réponses " +
    "n'est jamais relu par le MCP ensuite (il reste dans l'app).",
  input: z.object({
    exercice_id: uuidArg("exercice_id").optional().describe("Identifiant de l'exercice (rendu par `ajouter_exercices`)."),
    entretien_id: uuidArg("entretien_id").optional().describe("À défaut d'`exercice_id` : l'entretien…"),
    numero: z.number().int().min(1).max(1000).optional().describe("… et le rang de l'exercice dans sa fiche (1 = le premier)."),
    code: z.string().min(1).max(100000).describe("Le code (ou le texte de la réponse orale), recopié tel quel."),
    langage: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .optional()
      .describe(
        `Langage du code (python, cpp, java…) ; « ${PROSE_LANGUAGE} » pour une réponse orale. Absent : ${DEFAULT_ANSWER_LANGUAGE}.`,
      ),
    libelle: z.string().max(200).optional().describe("Libellé de la réponse (« Solution rendue », « Version optimisée »), s'il est donné."),
    note: z.string().max(2000).optional().describe("Note de la personne sur cette réponse (« passe 12/15 tests »), si elle la donne."),
  }),
  output: z.object({
    statut: z
      .enum(["ajoute", "deja_la", "refusee"])
      .describe("deja_la = ce même code est déjà gardé : rien d'écrit ; refusee = rien d'écrit."),
    exercice: z.object({ id: z.string(), titre: z.string() }),
    entretien: z.string().describe("« Entreprise — type du AAAA-MM-JJ »."),
    langage: z.string(),
    lignes: z.number().int(),
    annulation: annulationRef,
    message: z.string(),
  }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const exercise = await resolveExercise(ctx.db, input);
    const interview = await interviewById(ctx.db, exercise.interview_id);
    const fields = parseAnswer({ label: input.libelle, code: input.code, note: input.note });
    const language = (input.langage ?? DEFAULT_ANSWER_LANGUAGE).toLowerCase();
    const label = interviewLabel(interview);
    const out = {
      exercice: { id: exercise.id, titre: inline(exercise.title, 200) },
      entretien: label,
      langage: language,
      lignes: lineCount(fields.code),
      annulation: null as AnnulationRef,
    };
    const where = `l'exercice « ${inline(exercise.title, 120)} » de « ${label} »`;
    if ((await answerCodesOf(ctx.db, exercise.id)).some((a) => sameCode(a.code, fields.code))) {
      return { ...out, statut: "deja_la" as const, message: `Ce code est déjà gardé sur ${where} : rien n'a été ajouté.` };
    }
    await assertWriteAccess(ctx.db);
    const what = `${language}, ${out.lignes} ligne${out.lignes > 1 ? "s" : ""}${fields.label ? `, « ${inline(fields.label, 80)} »` : ""}`;
    const apercu = [{ objet: `Réponses de « ${inline(exercise.title, 120)} »`, avant: null, apres: `+ ${what}` }];
    if ((await confirmer(ctx, `Garder ta réponse (${what}) sur ${where} ?`, apercu)) === "refuse") {
      return { ...out, statut: "refusee" as const, message: "Tu n'as pas confirmé : rien n'a été ajouté." };
    }
    const digest = createHash("sha256").update(fields.code.replace(/\s+$/, "")).digest("hex");
    const id = stableUuid(ctx.user.userId, "ajouter_reponse", exercise.id, digest);
    const created = await insertAnswer(ctx.db, {
      id,
      importKey: mcpImportKey("answer", exercise.id, digest),
      exerciseId: exercise.id,
      language,
      fields,
    });
    // Pas d'`updated_at` sur une réponse : sa garde est l'empreinte de ce qui a été écrit (jamais le code lui-même).
    const journal = new Journal();
    if (created) {
      journal
        .unite(`Réponse (${what})`, `sur « ${inline(exercise.title, 120)} »`, "retirée")
        .ajout("interview_answer", id, { ecrit: { label: fields.label, language, code: fields.code, note: fields.note } });
    }
    const annulation = await enregistrer(ctx, "ajouter_reponse", journal);
    ctx.log.info("écriture", { action: "ajouter_reponse" });
    return { ...out, annulation, statut: "ajoute" as const, message: `Réponse gardée (${what}) sur ${where}.` };
  },

  render(out) {
    return `${out.message}${annulationTexte(out.annulation)}`;
  },
});

async function resolveExercise(
  sb: Parameters<typeof exerciseById>[0],
  input: { exercice_id?: string; entretien_id?: string; numero?: number },
): Promise<ExerciseBrief> {
  if (input.exercice_id) return exerciseById(sb, input.exercice_id);
  if (!input.entretien_id || input.numero === undefined) {
    throw new KairoError("entree_invalide", "Indique l'exercice : `exercice_id`, ou `entretien_id` et `numero`.");
  }
  const list = await exercisesOf(sb, (await interviewById(sb, input.entretien_id)).id);
  const found = list[input.numero - 1];
  if (!found)
    throw new KairoError(
      "introuvable",
      `Cet entretien a ${list.length} exercice${list.length > 1 ? "s" : ""} : pas de n° ${input.numero}.`,
    );
  return found;
}
