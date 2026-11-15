import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { fromDbError, KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, carteTouchee, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, candidatureById, writeError } from "../../kairo/ecritures.js";
import { inline } from "../../kairo/tiers.js";
import { candidatureRef, confirmer, offerLabel, stepLabel, uuidArg } from "./_ecriture.js";

export default defineTool({
  name: "retirer_du_pipeline",
  title: "Retirer une candidature jamais envoyée",
  description:
    "Retire du Pipeline une candidature encore dans « Repéré » (Wishlist), JAMAIS envoyée et que rien n'a touchée " +
    "(ni étape, ni note, ni entretien, ni préparation, ni copilote, ni formulaire, ni échéance, ni e-mail) : même geste " +
    "que « Retour dans l'Inbox » de l'app (la carte et sa ligne de timeline partent, l'offre revient dans l'Inbox). " +
    "Sinon refuse en disant pourquoi : une carte qui a vécu se déplace avec `changer_etape` (Refusé, Sans nouvelles…). " +
    "Demande d'abord la confirmation de la personne. Rend un jeton `annuler` qui remet la carte à l'identique (7 jours).",
  input: z.object({
    candidature_id: uuidArg("candidature_id").describe("Identifiant de la candidature (rendu par `suivi`)."),
  }),
  output: z.object({
    statut: z
      .enum(["retiree", "impossible", "refusee"])
      .describe("impossible = la carte a vécu (raison) : rien n'a été écrit ; refusee = la personne n'a pas confirmé."),
    candidature: candidatureRef,
    raison: z.string().nullable().describe("Pourquoi elle ne peut pas être retirée (statut impossible)."),
    message: z.string(),
    annulation: annulationRef,
  }),
  // Supprime la carte (comme l'app), annulable 7 jours ; la rejouer ne change plus rien.
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, { candidature_id }) {
    const app = await candidatureById(ctx.db, candidature_id);
    if (!app) throw new KairoError("introuvable", "Candidature introuvable pour ce compte (déjà retirée ?).");
    const offre = app.opportunity ? { id: app.opportunity.id, titre: app.opportunity.title, entreprise: app.opportunity.company } : null;
    const ref = { id: app.id, etape: stepLabel(app.status), offre };
    const label = offerLabel(app.opportunity);
    const raison = await carteTouchee(ctx.db, app.id);
    if (raison) {
      return {
        statut: "impossible" as const,
        candidature: ref,
        raison,
        message:
          `Kairo ne retire pas « ${label} » : ${raison}. Rien n'a changé. Pour la sortir du suivi sans rien perdre : ` +
          "`changer_etape` (Refusé, Sans nouvelles…).",
        annulation: null,
      };
    }
    await assertWriteAccess(ctx.db);

    const decision = await confirmer(ctx, `Retirer « ${label} » de ton Pipeline ? L'offre reviendra dans ton Inbox.`, [
      { objet: label, avant: stepLabel(app.status), apres: "retirée du Pipeline (l'offre revient dans l'Inbox)" },
    ]);
    if (decision === "refuse") {
      return { statut: "refusee" as const, candidature: ref, raison: null, message: "Rien n'a changé.", annulation: null };
    }

    // La ligne entière et sa timeline, pour la remettre à l'identique (une carte intacte : ni dossier, ni note).
    const full = await ctx.db.from("application").select("*").eq("id", app.id).maybeSingle();
    if (full.error) throw fromDbError(full.error);
    if (!full.data) throw new KairoError("introuvable", "Candidature introuvable pour ce compte (déjà retirée ?).");
    const acts = await ctx.db.from("activity").select("id,application_id,type,content,created_at").eq("application_id", app.id);
    if (acts.error) throw fromDbError(acts.error);

    // Garde `updated_at` : modifiée entre la vérification et maintenant → rien n'est retiré.
    const del = await ctx.db.from("application").delete().eq("id", app.id).eq("updated_at", app.updated_at).select("id");
    if (del.error) throw writeError(del.error);
    if (((del.data ?? []) as unknown[]).length === 0) {
      throw new KairoError("conflit", "Cette candidature vient d'être modifiée ailleurs : relis-la puis réessaie.");
    }
    // La base emporte la timeline (on delete cascade), comme « Retour dans l'Inbox » de l'app.

    const journal = new Journal();
    const unite = journal.unite(label, "retirée du Pipeline", stepLabel(app.status));
    // Ordre d'écriture : la timeline, puis la carte → l'annulation remet la carte d'abord.
    for (const a of (acts.data ?? []) as Record<string, unknown>[]) unite.retrait("activity", a);
    unite.retrait("application", full.data as Record<string, unknown>);
    const annulation = await enregistrer(ctx, "retirer_du_pipeline", journal);
    ctx.log.info("écriture", { action: "retirer_du_pipeline" });
    return {
      statut: "retiree" as const,
      candidature: { ...ref, etape: "retirée" },
      raison: null,
      message: "Retirée de ton Pipeline : l'offre est de retour dans ton Inbox.",
      annulation,
    };
  },

  render(out) {
    const o = out.candidature.offre;
    return `${o ? `${out.message} — ${inline(o.entreprise)} — ${inline(o.titre)}` : out.message}${annulationTexte(out.annulation)}`;
  },
});
