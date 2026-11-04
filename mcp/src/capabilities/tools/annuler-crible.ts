import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { cvRules, lastRevision, revert } from "../../kairo/cv.js";
import { assertWriteAccess } from "../../kairo/ecritures.js";
import { confirmationArg } from "./_cv.js";

export default defineTool({
  name: "annuler_crible",
  title: "Mon CV : annuler l'application du jury",
  description:
    "Annule la dernière application du jury sans offre au CV de base (`appliquer_crible`) : chaque ligne reprend son état d'avant, sauf " +
    "celles que la personne a changées depuis (gardées telles quelles). N'appelle cet outil qu'après que la personne a dit oui : " +
    "`confirmer: true` dans l'appel est sa confirmation.",
  input: z.object({ confirmer: confirmationArg }),
  output: z.object({ statut: z.literal("annule"), lignes_remises: z.number().int(), gardees: z.number().int(), message: z.string() }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },

  async run(ctx) {
    const last = await lastRevision(ctx.db);
    if (!last || last.revertedAt) throw new KairoError("introuvable", "Rien à annuler : aucune application du jury en cours sur ton CV.");
    await assertWriteAccess(ctx.db);
    const got = await revert(ctx.db, last.id);
    ctx.log.info("écriture", { action: "annuler_crible", remises: got.restored, gardees: got.kept });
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
