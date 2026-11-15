import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { fromDbError, KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, writeError } from "../../kairo/ecritures.js";
import { inline } from "../../kairo/tiers.js";
import { confirmer, uuidArg } from "./_ecriture.js";

export default defineTool({
  name: "ecarter_courrier",
  title: "Écarter un courrier",
  description:
    "Écarte un message de la file À vérifier (rendu par `courrier_a_verifier` ou `courrier`), après une confirmation. " +
    "Pas pour un courrier que Kairo a déjà appliqué. Rend un jeton `annuler`.",
  input: z.object({ message_id: uuidArg("message_id") }),
  output: z.object({ statut: z.enum(["ecarte", "refusee"]), message: z.string(), annulation: annulationRef }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  async run(ctx, { message_id }) {
    const read = await ctx.db
      .from("mail_message")
      .select("id,fate,sender_domain,received_at,updated_at")
      .eq("id", message_id)
      .maybeSingle();
    if (read.error) throw fromDbError(read.error);
    const row = read.data as { fate?: string; sender_domain?: string | null; received_at?: string | null } | null;
    if (!row) throw new KairoError("introuvable", "Courrier introuvable pour ce compte.");
    if (row.fate === "dismissed") return { statut: "ecarte" as const, message: "Courrier déjà écarté.", annulation: null };
    // Comme `appliquer_courrier` (phase 9) : l'annulation remet « à vérifier » ; écarter un courrier déjà
    // appliqué puis annuler ne le remettrait pas dans son état d'avant.
    if (row.fate !== "pending") throw new KairoError("conflit", "Ce courrier n'est plus dans la file À vérifier : Kairo l'a déjà traité.");
    await assertWriteAccess(ctx.db);
    // Ce que la personne reconnaît (domaine, jour), jamais un identifiant.
    const objet = `courrier de ${inline(row.sender_domain ?? "expéditeur inconnu", 80)}${row.received_at ? ` du ${row.received_at.slice(0, 10)}` : ""}`;
    if ((await confirmer(ctx, `Écarter ce ${objet} ?`, [{ objet, avant: "À vérifier", apres: "Écarté" }])) === "refuse")
      return { statut: "refusee" as const, message: "Rien n'a changé.", annulation: null };
    const written = await ctx.db.rpc("mail_dismiss", { p_id: message_id });
    if (written.error) throw writeError(written.error);
    const after = (Array.isArray(written.data) ? written.data[0] : written.data) as Record<string, unknown> | null;
    const journal = new Journal();
    journal
      .unite(objet, "Écarté", "À vérifier")
      .courrier(message_id, typeof after?.updated_at === "string" ? after.updated_at : undefined, true);
    return { statut: "ecarte" as const, message: "Courrier écarté.", annulation: await enregistrer(ctx, "ecarter_courrier", journal) };
  },
  render: (out) => `${out.message}${annulationTexte(out.annulation)}`,
});
