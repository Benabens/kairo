import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { fromDbError, KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, writeError } from "../../kairo/ecritures.js";
import { confirmer } from "./_ecriture.js";

const type = z.enum(["interdit", "limite_atteinte", "attendre_jusqu_au"]);
const row = z.object({
  id: z.string(),
  company: z.string(),
  kind: type,
  until: z.string().nullable(),
  note: z.string().nullable(),
  updated_at: z.string(),
});

export default defineTool({
  name: "regle_entreprise",
  title: "Déclarer une règle d’entreprise",
  description:
    "Déclare pour ce compte qu’une entreprise est interdite, que sa limite est atteinte, ou qu’il faut attendre une date. " +
    "Le drapeau rouge/orange est immédiat dans l’Inbox, reste annulable et ne modifie jamais le catalogue partagé.",
  input: z.object({
    entreprise: z.string().trim().min(1).max(160),
    type,
    date: z.iso.date().optional().describe("Obligatoire uniquement pour attendre_jusqu_au."),
    note: z.string().trim().max(300).optional(),
  }),
  output: z.object({
    statut: z.enum(["enregistree", "refusee"]),
    regle: row.nullable(),
    message: z.string(),
    annulation: annulationRef,
  }),
  // Remplace la règle déjà déclarée pour l'entreprise (interdite / limite / date) : écrasement, donc destructif.
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    if ((input.type === "attendre_jusqu_au") !== Boolean(input.date))
      throw new KairoError("entree_invalide", "La date est obligatoire seulement pour « attendre jusqu’au ». ");
    await assertWriteAccess(ctx.db);
    const before = await ctx.db.rpc("company_apply_rule_find", { p_company: input.entreprise }).maybeSingle();
    // Erreurs de base traduites (paywall SQL → acces_inactif, jamais un message PostgREST brut ; phase 9).
    if (before.error && !["PGRST116", "PGRST205"].includes(before.error.code ?? "")) throw fromDbError(before.error);
    const label =
      input.type === "interdit" ? "interdite" : input.type === "limite_atteinte" ? "limite atteinte" : `attendre jusqu’au ${input.date}`;
    if (
      (await confirmer(ctx, `Marquer ${input.entreprise} : ${label} ?`, [
        { objet: input.entreprise, avant: before.data ? "règle existante" : "aucune règle personnelle", apres: label },
      ])) === "refuse"
    )
      return { statut: "refusee" as const, regle: null, message: "Rien n’a changé.", annulation: null };
    const saved = await ctx.db.rpc("company_apply_rule_set", {
      p_company: input.entreprise,
      p_kind: input.type,
      p_until: input.date ?? null,
      p_note: input.note ?? null,
    });
    if (saved.error) throw writeError(saved.error);
    const parsed = row.parse(Array.isArray(saved.data) ? saved.data[0] : saved.data);
    const journal = new Journal();
    const unit = journal.unite(input.entreprise, label, before.data ? "règle existante" : "aucune règle personnelle");
    if (before.data) unit.modification("company_apply_rule", parsed.id, before.data as Record<string, unknown>, parsed, parsed.updated_at);
    else unit.ajout("company_apply_rule", parsed.id, { depuis: parsed.updated_at, intacte: true });
    return {
      statut: "enregistree" as const,
      regle: parsed,
      message: `Règle enregistrée pour ${input.entreprise} : ${label}.`,
      annulation: await enregistrer(ctx, "regle_entreprise", journal),
    };
  },
  render: (out) => `${out.message}${annulationTexte(out.annulation)}`,
});
