import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { cvRules, lastRevision, revert } from "../../kairo/cv.js";
import { assertWriteAccess } from "../../kairo/ecritures.js";
import { confirmer } from "./_ecriture.js";

export default defineTool({
  name: "annuler_corrections_cv",
  aliases: ["annuler_crible"],
  title: "Undo the CV corrections last applied to my base CV",
  description:
    "Remet le CV de base (« Mon CV ») tel qu'il était avant la dernière application des corrections du jury sans offre " +
    "(`appliquer_corrections_cv`) : chaque ligne reprend son état d'avant, sauf celles que la personne a changées depuis (gardées " +
    "telles quelles). Demande d'abord la confirmation.",
  input: z.object({}),
  output: z.object({
    statut: z.enum(["annule", "refusee"]).describe("refusee = la personne n'a pas confirmé : rien n'a été écrit."),
    lignes_remises: z.number().int(),
    gardees: z.number().int(),
    message: z.string(),
  }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },

  async run(ctx) {
    const last = await lastRevision(ctx.db);
    if (!last || last.revertedAt) throw new KairoError("introuvable", "Rien à annuler : aucune application du jury en cours sur ton CV.");
    await assertWriteAccess(ctx.db);
    if (
      (await confirmer(
        ctx,
        "Remettre ton CV de base comme avant l'application du jury ? Une ligne que tu as changée depuis reste telle quelle.",
        [{ objet: "Ton CV de base", avant: "avec les corrections du jury", apres: "comme avant (sauf les lignes changées depuis)" }],
      )) === "refuse"
    ) {
      return { statut: "refusee" as const, lignes_remises: 0, gardees: 0, message: "Tu n'as pas confirmé : ton CV n'a pas changé." };
    }
    const got = await revert(ctx.db, last.id);
    ctx.log.info("écriture", { action: "annuler_corrections_cv", remises: got.restored, gardees: got.kept });
    return {
      statut: "annule" as const,
      lignes_remises: got.restored,
      gardees: got.kept,
      // La phrase de l'écran (règle de l'app, copiée par `sync:cv`).
      message: cvRules.revertMessage(got.restored, got.kept),
    };
  },

  render(out) {
    return out.message;
  },
});
