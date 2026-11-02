import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { applyReview, cvRules, readJury } from "../../kairo/cv.js";
import { assertWriteAccess } from "../../kairo/ecritures.js";
import { confirmationArg, requireRead } from "./_cv.js";

export default defineTool({
  name: "appliquer_crible",
  title: "Mon CV : appliquer le jury à mon CV de base",
  description:
    "Applique au CV de base (« Mon CV ») les corrections GARDÉES ou MODIFIÉES du jury sans offre (`decider_jury`) — comme « Appliquer à " +
    "mon CV de base » dans l'app. Une ligne retirée sort du CV actuel avec sa fiche (jamais supprimée). La trace est gardée : " +
    "`annuler_crible` revient à l'avant. N'appelle cet outil qu'après que la personne a dit oui à CE changement : `confirmer: true` dans " +
    "l'appel est sa confirmation. Refusé si le CV a changé depuis le jury (relance-le).",
  input: z.object({ confirmer: confirmationArg }),
  output: z.object({ statut: z.enum(["applique", "rien_a_appliquer"]), lignes_changees: z.number().int(), message: z.string() }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },

  async run(ctx) {
    const row = await readJury(ctx.db, null);
    if (!row) throw new KairoError("introuvable", "Pas encore de jury sans offre : lance-le avec `lancer_jury`.");
    const a = row.adaptation;
    requireRead(a);
    const plan = cvRules.basePlan(a);
    const changed = plan.filter((p) => {
      const b = a.base.find((x) => x.id === p.id);
      return p.removed || !b || b.text !== p.text || b.position !== p.position;
    }).length;
    if (changed === 0) {
      return {
        statut: "rien_a_appliquer" as const,
        lignes_changees: 0,
        message: "Aucune correction gardée : rien ne changerait dans ton CV. Décide d'abord (`decider_jury`).",
      };
    }
    await assertWriteAccess(ctx.db);
    await applyReview(ctx.db, a);
    ctx.log.info("écriture", { action: "appliquer_crible", lignes: changed });
    return {
      statut: "applique" as const,
      lignes_changees: changed,
      message: `Appliqué à ton CV de base : ${changed} ligne${changed > 1 ? "s" : ""} changée${changed > 1 ? "s" : ""}. Tu peux revenir à l'avant avec \`annuler_crible\` (ou dans l'app).`,
    };
  },

  render(out) {
    return out.message;
  },
});
