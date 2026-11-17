import { createHash } from "node:crypto";
import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { type AnnulationRef, annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, stableUuid, writeError } from "../../kairo/ecritures.js";
import { GRADE_LABELS, type Grade, nextPassage, readTraining, TRAINING_UNAVAILABLE } from "../../kairo/entrainement.js";
import { inline } from "../../kairo/tiers.js";
import { questionView } from "./_entrainement.js";

const dayCount = (n: number) => `${n} jour${n > 1 ? "s" : ""}`;

export default defineTool({
  name: "noter_reponse",
  title: "Noter une réponse d'entraînement",
  description:
    "Note la réponse de la personne à une question servie par `prochaine_question` : `cle` (telle que rendue), une note de 1 à 4 " +
    "(1 Raté : elle ne savait pas ; 2 Difficile : trouvé avec peine ou incomplet ; 3 Bien : juste, sans trop d'effort ; 4 Facile : " +
    "immédiat et complet) et un retour court (ce qui manquait, ce qu'il faut revoir). Le moteur (FSRS) en tire le jour où la " +
    "question revient. Écrit sans demander de confirmation : c'est la séance que la personne a lancée, et la note s'annule " +
    "7 jours par `annuler`. Une même note rejouée le même jour n'est pas écrite deux fois.",
  input: z.object({
    cle: z.string().trim().min(1).max(80).describe("La `cle` de la question (rendue par `prochaine_question`)."),
    note: z.number().int().min(1).max(4).describe("1 Raté · 2 Difficile · 3 Bien · 4 Facile."),
    retour: z.string().trim().min(1).max(2000).describe("Ton retour à la personne, court : ce qui était juste, ce qui manquait."),
    reponse: z.string().trim().max(8000).optional().describe("Sa réponse en résumé, si elle veut la garder (sinon rien)."),
  }),
  output: z.object({
    statut: z.enum(["notee", "deja_notee"]).describe("deja_notee = cette même note est déjà écrite aujourd'hui : rien de plus."),
    question: z.object({ cle: z.string(), titre: z.string(), espace: z.string() }),
    note: z.object({ valeur: z.number().int(), libelle: z.string() }),
    revient_le: z.string().describe("Le jour où la question revient (AAAA-MM-JJ, Lausanne)."),
    dans_jours: z.number().int(),
    passages: z.number().int().describe("Nombre de passages de cette question, celui-ci compris."),
    annulation: annulationRef,
    message: z.string(),
  }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  solo:
    "noter sa réponse est le geste même de la séance que la personne a lancée (vingt questions ne valent pas vingt accords) ; " +
    "l'écriture ne touche que son journal d'entraînement et s'annule 7 jours par `annuler`.",

  async run(ctx, input) {
    const data = await readTraining(ctx.db, ctx.clock.now());
    const item = data.items.find((i) => i.key === input.cle);
    if (!item) {
      throw new KairoError("introuvable", "Cette question n'est pas (ou plus) dans ton entraînement : reprends `prochaine_question`.");
    }
    const grade = input.note as Grade;
    const view = questionView(item, data);
    const row = nextPassage(item.last, grade, data.today);
    const digest = createHash("sha256")
      .update(`${input.retour}\u001f${input.reponse ?? ""}`)
      .digest("hex");
    const id = stableUuid(ctx.user.userId, "noter_reponse", item.key, data.today, String(grade), digest);
    const passages = (item.last?.count ?? 0) + 1;
    const out = {
      question: { cle: item.key, titre: inline(view.titre, 200), espace: view.espace_libelle },
      note: { valeur: grade, libelle: GRADE_LABELS[grade] },
      revient_le: row.due_on,
      dans_jours: row.interval_days,
      passages,
    };
    await assertWriteAccess(ctx.db);
    const written: Record<string, unknown> = {
      id,
      ...(item.source === "mine" ? { exercise_id: item.key } : { real_key: item.key }),
      ...row,
      feedback: input.retour,
      answer: input.reponse ?? null,
      origin: "mcp",
    };
    const { error } = await ctx.db.from("training_review").insert(written);
    if (error) {
      if (error.code === "23505") {
        return {
          ...out,
          passages: item.last?.count ?? 1,
          statut: "deja_notee" as const,
          annulation: null as AnnulationRef,
          message: `Déjà notée aujourd'hui (${GRADE_LABELS[grade]}) : rien de plus n'a été écrit.`,
        };
      }
      if (error.code === "PGRST205" || error.code === "42P01") throw new KairoError("indisponible", TRAINING_UNAVAILABLE);
      if (/training_review_(order|future)/.test(error.message ?? "")) {
        throw new KairoError("conflit", "Un passage plus récent de cette question existe déjà : reprends `prochaine_question`.");
      }
      if (/training_review_cap/.test(error.message ?? "")) {
        throw new KairoError("quota_depasse", "50 000 passages au plus par compte : ton journal d'entraînement est plein.");
      }
      throw writeError(error);
    }
    const journal = new Journal();
    journal
      .unite(`Note « ${GRADE_LABELS[grade]} » sur « ${inline(view.titre, 120)} »`, GRADE_LABELS[grade], "retirée")
      .ajout("training_review", id, { ecrit: { grade, reviewed_on: row.reviewed_on, due_on: row.due_on, feedback: input.retour } });
    const annulation = await enregistrer(ctx, "noter_reponse", journal);
    ctx.log.info("écriture", { action: "noter_reponse", note: grade });
    return {
      ...out,
      statut: "notee" as const,
      annulation,
      message: `${GRADE_LABELS[grade]} : « ${inline(view.titre, 120)} » revient le ${row.due_on} (dans ${dayCount(row.interval_days)}).`,
    };
  },

  render(out) {
    return `${out.message}${annulationTexte(out.annulation)}`;
  },
});
