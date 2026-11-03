import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { readJury, sendRequest } from "../../kairo/cv.js";
import { shown } from "../../kairo/cv-mask.js";
import { assertWriteAccess } from "../../kairo/ecritures.js";
import { offerArg, requireRead } from "./_cv.js";
import { confirmer } from "./_ecriture.js";

export default defineTool({
  name: "demande_jury",
  title: "Mon CV : ce que je veux en plus",
  description:
    "Envoie au jury ce que la personne veut en plus, dans ses mots (« mets BABOO en leadership », « remonte ReCHor ») : l'IA le traduit " +
    "en corrections de lignes, qui arrivent sous « Ta demande » et se décident comme les autres (`resultat_jury`, puis `decider_jury`). " +
    "Sa parole vaut source ; rien n'est inventé au-delà. Deux demandes par passe du jury, après un jury lu. Demande la confirmation.",
  input: z.object({
    offre_id: offerArg,
    demande: z.string().trim().min(1).max(2000).describe("La demande, avec les mots de la personne."),
  }),
  output: z.object({ statut: z.enum(["envoyee", "refusee"]), message: z.string() }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },

  async run(ctx, input) {
    const row = await readJury(ctx.db, input.offre_id ?? null);
    if (!row) throw new KairoError("introuvable", "Pas encore de jury : lance-le avec `lancer_jury`.");
    requireRead(row.adaptation);
    await assertWriteAccess(ctx.db);
    if ((await confirmer(ctx, `Envoyer au jury ta demande : « ${shown(input.demande, 300)} » ?`)) === "refuse") {
      return { statut: "refusee" as const, message: "Tu n'as pas confirmé : la demande n'est pas partie." };
    }
    await sendRequest(ctx.db, row.adaptation.id, input.demande);
    ctx.log.info("écriture", { action: "demande_jury" });
    return {
      statut: "envoyee" as const,
      message: "Demande envoyée : ses corrections arrivent sous « Ta demande » en moins d'une minute (`resultat_jury`).",
    };
  },

  render(out) {
    return out.message;
  },
});
