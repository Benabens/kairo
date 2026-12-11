import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { applyReview, cvRules, readJury } from "../../kairo/cv.js";
import { assertWriteAccess } from "../../kairo/ecritures.js";
import { requireRead } from "./_cv.js";
import { confirmer } from "./_ecriture.js";

export default defineTool({
  name: "appliquer_corrections_cv",
  aliases: ["appliquer_crible"],
  title: "Apply the kept CV corrections to my base CV",
  description:
    "Réécrit le CV de base (« Mon CV ») avec les corrections du jury sans offre que la personne a GARDÉES ou MODIFIÉES " +
    "(`decider_jury`) — comme « Appliquer à mon CV de base » dans l'app. Une ligne retirée sort du CV actuel avec sa fiche (jamais " +
    "supprimée). La trace est gardée : `annuler_corrections_cv` revient à l'avant. Demande d'abord la confirmation. Refusé si le CV a " +
    "changé depuis le jury (relance-le).",
  input: z.object({}),
  output: z.object({
    statut: z.enum(["applique", "rien_a_appliquer", "refusee"]).describe("refusee = la personne n'a pas confirmé : rien n'a été écrit."),
    lignes_changees: z.number().int(),
    message: z.string(),
  }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },

  async run(ctx) {
    const row = await readJury(ctx.db, null);
    if (!row) throw new KairoError("introuvable", "Pas encore de jury sans offre : lance-le avec `lancer_jury`.");
    const a = row.adaptation;
    requireRead(a);
    // Même compte que l'écran : texte, place ou retrait (règle de l'app, copiée par `sync:cv`).
    const changed = cvRules.changedLines(a).length;
    if (changed === 0) {
      return {
        statut: "rien_a_appliquer" as const,
        lignes_changees: 0,
        message: "Aucune correction gardée : rien ne changerait dans ton CV. Décide d'abord (`decider_jury`).",
      };
    }
    await assertWriteAccess(ctx.db);
    const lignes = `${changed} ligne${changed > 1 ? "s" : ""}`;
    if (
      (await confirmer(
        ctx,
        `Appliquer à ton CV de base les corrections gardées du jury (${lignes}) ? \`annuler_corrections_cv\` revient à l'avant.`,
        [
          {
            objet: "Ton CV de base",
            avant: "tel qu'aujourd'hui",
            apres: `${lignes} changée${changed > 1 ? "s" : ""} par tes décisions (trace gardée)`,
          },
        ],
      )) === "refuse"
    ) {
      return { statut: "refusee" as const, lignes_changees: 0, message: "Tu n'as pas confirmé : ton CV n'a pas changé." };
    }
    await applyReview(ctx.db, a);
    ctx.log.info("écriture", { action: "appliquer_corrections_cv", lignes: changed });
    return {
      statut: "applique" as const,
      lignes_changees: changed,
      message: `Appliqué à ton CV de base : ${changed} ligne${changed > 1 ? "s" : ""} changée${changed > 1 ? "s" : ""}. Tu peux revenir à l'avant avec \`annuler_corrections_cv\` (ou dans l'app).`,
    };
  },

  render(out) {
    return out.message;
  },
});
