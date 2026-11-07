import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { fromDbError, KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, candidatureById } from "../../kairo/ecritures.js";
import { inline } from "../../kairo/tiers.js";
import { confirmer, offerLabel, uuidArg } from "./_ecriture.js";

const ACTIONS = ["rattacher", "creer", "ignorer"] as const;

export default defineTool({
  name: "appliquer_courrier",
  title: "Traiter un courrier à vérifier",
  description:
    "Traite une ligne de `courrier_a_verifier` exactement comme les boutons du Courrier : rattacher, créer la candidature trouvée, ou ignorer. " +
    "Demande l'accord explicite avant toute écriture et rend un jeton `annuler`.",
  input: z.object({
    id: uuidArg("id"),
    candidature_id: uuidArg("candidature_id").optional(),
    action: z.enum(ACTIONS).optional(),
  }),
  output: z.object({
    statut: z.enum(["applique", "ignore", "refusee"]),
    action: z.enum(ACTIONS),
    message: z.string(),
    annulation: annulationRef,
  }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const { data, error } = await ctx.db
      .from("mail_message")
      .select("id,received_at,sender_domain,reading,fate,why,application_id,candidates,step,found_company,found_title,updated_at")
      .eq("id", input.id)
      .maybeSingle();
    if (error) throw fromDbError(error);
    const row = data as Record<string, unknown> | null;
    if (!row) throw new KairoError("introuvable", "Courrier introuvable pour ce compte.");
    if (row.fate !== "pending") throw new KairoError("conflit", "Ce courrier n'est plus dans la file À vérifier.");

    const action = input.action ?? (row.found_company && !input.candidature_id ? "creer" : input.candidature_id ? "rattacher" : null);
    if (!action) throw new KairoError("entree_invalide", "Choisis une candidature et l'action rattacher, ou choisis ignorer.");
    if (action === "rattacher" && !input.candidature_id) throw new KairoError("entree_invalide", "Choisis la candidature à rattacher.");
    if (action === "creer" && !row.found_company)
      throw new KairoError("entree_invalide", "Ce courrier ne propose pas de nouvelle candidature.");

    const app = input.candidature_id ? await candidatureById(ctx.db, input.candidature_id) : null;
    if (input.candidature_id && !app) throw new KairoError("introuvable", "Candidature introuvable pour ce compte.");
    await assertWriteAccess(ctx.db);
    const label = app?.opportunity
      ? offerLabel(app.opportunity)
      : `${inline(String(row.found_company ?? row.sender_domain ?? "Courrier"))} — ${inline(String(row.found_title ?? "candidature"))}`;
    const apres =
      action === "ignorer" ? "Écarté" : action === "creer" ? "Candidature créée" : `Rattaché${row.step ? ` · ${String(row.step)}` : ""}`;
    const decision = await confirmer(ctx, `${action === "ignorer" ? "Écarter" : "Appliquer"} ce courrier pour « ${label} » ?`, [
      { objet: label, avant: "À vérifier", apres },
    ]);
    if (decision === "refuse") return { statut: "refusee" as const, action, message: "Rien n'a changé.", annulation: null };

    const fn = action === "ignorer" ? "mail_dismiss" : action === "creer" ? "mail_found_add" : "mail_apply";
    const args =
      action === "ignorer"
        ? { p_id: input.id }
        : action === "creer"
          ? { p_id: input.id, p_title: null, p_step: null }
          : { p_id: input.id, p_application: input.candidature_id, p_step: null };
    const written = await ctx.db.rpc(fn, args);
    if (written.error) throw fromDbError(written.error);
    const after = (Array.isArray(written.data) ? written.data[0] : written.data) as Record<string, unknown> | null;
    if (!after) throw new KairoError("indisponible", "Kairo n'a pas pu relire le courrier traité.");

    const journal = new Journal();
    const unite = journal.unite(label, apres, "À vérifier");
    if (action === "ignorer") {
      unite.modification("mail_message", input.id, { fate: "pending" }, { fate: "dismissed" }, String(after.updated_at ?? ""));
    } else {
      unite.courrier(input.id, typeof after.updated_at === "string" ? after.updated_at : undefined);
    }
    const annulation = await enregistrer(ctx, "appliquer_courrier", journal);
    return {
      statut: action === "ignorer" ? ("ignore" as const) : ("applique" as const),
      action,
      message: action === "ignorer" ? "Courrier écarté." : "Courrier appliqué.",
      annulation,
    };
  },
  render: (out) => `${out.message}${annulationTexte(out.annulation)}`,
});
