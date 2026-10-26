import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { APPLICATION_STATUS_LABELS, reponseOf } from "../../kairo/labels.js";
import { trackedApplications } from "../../kairo/queries.js";
import { personText } from "../../kairo/ressources.js";

const offreRef = z.object({ id: z.string(), titre: z.string(), entreprise: z.string(), lieu: z.string(), lien: z.string() });

export default defineTool({
  name: "suivi",
  title: "Suivi des candidatures",
  description:
    "Candidatures en cours du compte (hors ignorées) avec leur statut, la dernière réponse et les dates, les plus récentes d'abord.",
  input: z.object({
    limite: z.number().int().min(1).max(200).optional().describe("Nombre de candidatures au plus (défaut 50, max 200)."),
  }),
  output: z.object({
    candidatures: z.array(
      z.object({
        id: z.string(),
        statut: z.string().describe("Étape du Pipeline, en français."),
        reponse: z.enum(["oui", "non", "en_attente"]).describe("Dérivée du statut, jamais devinée."),
        candidate_le: z.string().nullable(),
        dernier_contact_le: z.string().nullable(),
        prochaine_echeance: z.string().nullable(),
        notes: z.string().nullable(),
        offre: offreRef.nullable().describe("null si l'offre n'est plus visible pour ce compte."),
      }),
    ),
    total_renvoye: z.number().int(),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const rows = await trackedApplications(ctx.db, input.limite ?? 50);
    const candidatures = rows.map((r) => ({
      id: r.id,
      statut: APPLICATION_STATUS_LABELS[r.status] ?? r.status,
      reponse: reponseOf(r.status),
      candidate_le: r.applied_at,
      dernier_contact_le: r.last_contact_at,
      prochaine_echeance: r.next_action_date ?? r.next_due_at,
      // Texte libre de la personne : sans e-mail ni téléphone (comme le module C, audit S12).
      notes: personText(r.notes),
      offre: r.opportunity
        ? {
            id: r.opportunity.id,
            titre: r.opportunity.title,
            entreprise: r.opportunity.company,
            lieu: r.opportunity.location,
            lien: r.opportunity.url ?? "",
          }
        : null,
    }));
    return { candidatures, total_renvoye: candidatures.length };
  },

  render(out) {
    if (out.candidatures.length === 0) return "Aucune candidature suivie.";
    return out.candidatures
      .map((c, i) => {
        const o = c.offre;
        const titre = o ? `${o.entreprise} — ${o.titre}` : "(offre indisponible)";
        const dates = [
          c.candidate_le ? `candidaté le ${String(c.candidate_le).slice(0, 10)}` : null,
          c.prochaine_echeance ? `prochaine échéance ${String(c.prochaine_echeance).slice(0, 10)}` : null,
        ]
          .filter(Boolean)
          .join(", ");
        const reponse = String(c.reponse).replace(/_/g, " ");
        return `${i + 1}. ${titre} — ${c.statut} (réponse : ${reponse})${dates ? ` — ${dates}` : ""} · candidature ${c.id}${o ? ` · offre ${o.id}` : ""}`;
      })
      .join("\n");
  },
});
