import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { fromDbError, KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess } from "../../kairo/ecritures.js";
import { confirmer, uuidArg } from "./_ecriture.js";

export default defineTool({
  name: "ecarter_courrier",
  title: "Écarter un courrier",
  description: "Écarte un message rendu par `courrier`, après une confirmation. Rend un jeton `annuler`.",
  input: z.object({ message_id: uuidArg("message_id") }),
  output: z.object({ statut: z.enum(["ecarte", "refusee"]), message: z.string(), annulation: annulationRef }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  async run(ctx, { message_id }) {
    const read = await ctx.db.from("mail_message").select("id,fate,updated_at").eq("id", message_id).maybeSingle();
    if (read.error) throw fromDbError(read.error);
    const row = read.data as { fate?: string } | null;
    if (!row) throw new KairoError("introuvable", "Courrier introuvable pour ce compte.");
    if (row.fate === "dismissed") return { statut: "ecarte" as const, message: "Courrier déjà écarté.", annulation: null };
    await assertWriteAccess(ctx.db);
    if ((await confirmer(ctx, "Écarter ce courrier ?", [{ objet: `message ${message_id}`, avant: "Lu", apres: "Écarté" }])) === "refuse")
      return { statut: "refusee" as const, message: "Rien n'a changé.", annulation: null };
    const written = await ctx.db.rpc("mail_dismiss", { p_id: message_id });
    if (written.error) throw fromDbError(written.error);
    const after = (Array.isArray(written.data) ? written.data[0] : written.data) as Record<string, unknown> | null;
    const journal = new Journal();
    journal
      .unite(`message ${message_id}`, "Écarté", "Lu")
      .courrier(message_id, typeof after?.updated_at === "string" ? after.updated_at : undefined, true);
    return { statut: "ecarte" as const, message: "Courrier écarté.", annulation: await enregistrer(ctx, "ecarter_courrier", journal) };
  },
  render: (out) => `${out.message}${annulationTexte(out.annulation)}`,
});
