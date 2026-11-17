import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, writeError } from "../../kairo/ecritures.js";
import { PAS_ENCORE } from "../../kairo/lecture.js";
import { inline } from "../../kairo/tiers.js";
import { readRow, toPost } from "../../kairo/veille.js";
import { uuidArg } from "./_ecriture.js";

export default defineTool({
  name: "retirer_veille",
  title: "Retirer une fiche de veille",
  description:
    "Retire une fiche de Leviers › Veille compétences (son `id` vient de `veille_competences`). Seulement quand la personne le " +
    "demande. Écrit sans demander de confirmation (fiche privée du compte) : la fiche revient à l'identique par `annuler` pendant " +
    "7 jours (sa capture, si la page Veille ne l'a pas déjà effacée).",
  input: z.object({ id: uuidArg("la fiche à retirer") }),
  output: z.object({
    statut: z.enum(["retiree", "deja_absente"]),
    fiche: z.object({ id: z.string(), resume: z.string(), role: z.string().nullable() }),
    annulation: annulationRef,
    message: z.string(),
  }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  solo:
    "retirer une fiche de sa veille, à la demande de la personne, ne touche que cette fiche privée du compte ; elle revient à " +
    "l'identique 7 jours par `annuler`.",

  async run(ctx, input) {
    let row: Record<string, unknown> | null;
    try {
      row = await readRow(ctx.db, input.id);
    } catch (e) {
      const err = e as { code?: string };
      if (err.code === "PGRST205" || err.code === "42P01") throw new KairoError("indisponible", PAS_ENCORE("La veille compétences"));
      throw writeError(e as never);
    }
    if (!row) {
      return {
        statut: "deja_absente" as const,
        fiche: { id: input.id, resume: "", role: null },
        annulation: null,
        message: "Cette fiche n'est pas (ou plus) dans ta veille : rien à retirer.",
      };
    }
    const post = toPost(row);
    await assertWriteAccess(ctx.db);
    const del = await ctx.db.from("skill_post").delete().eq("id", post.id).select("id");
    if (del.error) throw writeError(del.error);
    const fiche = { id: post.id, resume: inline(post.summary, 600), role: post.role };
    if (!((del.data ?? []) as unknown[]).length) {
      return {
        statut: "deja_absente" as const,
        fiche,
        annulation: null,
        message: "Cette fiche n'est plus dans ta veille : rien à retirer.",
      };
    }
    const journal = new Journal();
    journal.unite(`Fiche de veille « ${inline(post.role ?? post.summary, 100)} »`, "retirée", "remise").retrait("skill_post", row);
    const annulation = await enregistrer(ctx, "retirer_veille", journal);
    ctx.log.info("écriture", { action: "retirer_veille" });
    return {
      statut: "retiree" as const,
      fiche,
      annulation,
      message: `Fiche retirée de ta veille : « ${inline(post.role ?? post.summary, 120)} ».`,
    };
  },

  render(out) {
    return `${out.message}${annulationTexte(out.annulation)}`;
  },
});
