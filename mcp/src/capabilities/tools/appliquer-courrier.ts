import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { fromDbError, KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, candidatureById, writeError } from "../../kairo/ecritures.js";
import { inline } from "../../kairo/tiers.js";
import { confirmer, offerLabel, uuidArg } from "./_ecriture.js";

const ACTIONS = ["rattacher", "creer", "ignorer"] as const;
type CourrierChoice = { key: string; label: string; action: (typeof ACTIONS)[number]; id?: string };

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

    await assertWriteAccess(ctx.db);
    let action = input.action ?? null;
    let candidatureId = input.candidature_id;
    if (!action) {
      const ids = Array.isArray(row.candidates) ? row.candidates.filter((id): id is string => typeof id === "string") : [];
      const apps = await Promise.all(ids.map(async (id) => ({ id, app: await candidatureById(ctx.db, id) })));
      const choices: CourrierChoice[] = [
        ...apps.flatMap(({ id, app }) =>
          app?.opportunity
            ? [{ key: `rattacher:${id}`, label: `Rattacher à ${offerLabel(app.opportunity)}`, action: "rattacher" as const, id }]
            : [],
        ),
        ...(row.found_company && row.found_title
          ? [
              {
                key: "creer",
                label: `Créer ${inline(String(row.found_company))} — ${inline(String(row.found_title))}`,
                action: "creer" as const,
              },
            ]
          : []),
        { key: "ignorer", label: "Ignorer ce courrier", action: "ignorer" as const },
      ];
      const keys = choices.map((c) => c.key) as [string, ...string[]];
      const picked = await ctx.input.elicit("action", {
        message: "Que veux-tu faire de ce courrier à vérifier ?",
        schema: z.object({ decision: z.enum(keys) }),
        choix: choices.map((c) => ({ libelle: c.label, arguments: { action: c.action, ...(c.id && { candidature_id: c.id }) } })),
      });
      if (picked.action !== "accept")
        return { statut: "refusee" as const, action: "ignorer" as const, message: "Rien n'a changé.", annulation: null };
      const choice = choices.find((c) => c.key === picked.content.decision);
      if (!choice) return { statut: "refusee" as const, action: "ignorer" as const, message: "Rien n'a changé.", annulation: null };
      action = choice.action;
      candidatureId = choice.id;
    }
    if (action === "rattacher" && !candidatureId) throw new KairoError("entree_invalide", "Choisis la candidature à rattacher.");
    if (action === "creer" && !row.found_company)
      throw new KairoError("entree_invalide", "Ce courrier ne propose pas de nouvelle candidature.");
    if (action === "creer" && !row.found_title)
      throw new KairoError("entree_invalide", "L'e-mail ne cite pas l'intitulé : ajoute-le d'abord dans le Courrier Kairo.");

    const app = candidatureId ? await candidatureById(ctx.db, candidatureId) : null;
    if (candidatureId && !app) throw new KairoError("introuvable", "Candidature introuvable pour ce compte.");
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
          : { p_id: input.id, p_application: candidatureId, p_step: null };
    const written = await ctx.db.rpc(fn, args);
    if (written.error) throw writeError(written.error);
    const after = (Array.isArray(written.data) ? written.data[0] : written.data) as Record<string, unknown> | null;
    if (!after) throw new KairoError("indisponible", "Kairo n'a pas pu relire le courrier traité.");

    const journal = new Journal();
    const unite = journal.unite(label, apres, "À vérifier");
    unite.courrier(input.id, typeof after.updated_at === "string" ? after.updated_at : undefined, action === "ignorer");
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
