import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { APPLICATION_STATUS_LABELS, reponseOf } from "../../kairo/labels.js";
import { trackedApplications } from "../../kairo/queries.js";
import { personText } from "../../kairo/ressources.js";

const offreRef = z.object({ id: z.string(), titre: z.string(), entreprise: z.string(), lieu: z.string(), lien: z.string() });

export default defineTool({
  name: "suivi",
  title: "Suivi des candidatures",
  description:
    "Candidatures en cours du compte (hors ignorées) avec leur statut, la dernière réponse et les dates, les plus récentes d'abord. " +
    "Pas pour les offres pas encore suivies (`inbox`) ni pour les relances à faire (`candidatures_sans_suite`).",
  input: z.object({
    limite: z.number().int().min(1).max(50).optional().describe("Candidatures par page (défaut 25, max 50)."),
    curseur: z.string().max(300).optional().describe("`curseur_suivant` de la page précédente, tel quel."),
    inclure_notes: z.boolean().optional().describe("Défaut false : omet les notes complètes. true : les inclut."),
    statut: z.string().trim().optional().describe("Filtre par étape, en français ou valeur Kairo."),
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
        notes: z.string().nullable().optional(),
        offre: offreRef.nullable().describe("null si l'offre n'est plus visible pour ce compte."),
      }),
    ),
    total_renvoye: z.number().int(),
    curseur_suivant: z.string().nullable(),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const limite = input.limite ?? 25;
    let cursor: { updatedAt: string; id: string } | undefined;
    if (input.curseur) {
      const raw = Buffer.from(input.curseur, "base64url").toString("utf8");
      const match = /^(\d{4}-\d\d-\d\dT[^|]{5,35})\|([0-9a-f-]{36})$/.exec(raw);
      if (!match) throw new KairoError("entree_invalide", "Curseur illisible : repars de la première page (sans curseur).");
      const [, updatedAt, id] = match;
      cursor = { updatedAt, id };
    }
    const wanted = input.statut
      ?.normalize("NFD")
      .replace(/\p{M}+/gu, "")
      .toLowerCase();
    const status = wanted
      ? Object.entries(APPLICATION_STATUS_LABELS).find(([key, label]) =>
          [key, label].some(
            (v) =>
              v
                .normalize("NFD")
                .replace(/\p{M}+/gu, "")
                .toLowerCase() === wanted,
          ),
        )?.[0]
      : undefined;
    if (wanted && !status) throw new KairoError("entree_invalide", `Étape inconnue : « ${input.statut} ».`);
    const all = await trackedApplications(ctx.db, limite + 1, cursor, status);
    const rows = all.slice(0, limite);
    const candidatures = rows.map((r) => ({
      id: r.id,
      statut: APPLICATION_STATUS_LABELS[r.status] ?? r.status,
      reponse: reponseOf(r.status),
      candidate_le: r.applied_at,
      dernier_contact_le: r.last_contact_at,
      prochaine_echeance: r.next_action_date ?? r.next_due_at,
      // Texte libre de la personne : sans e-mail ni téléphone (comme le module C, audit S12).
      ...(input.inclure_notes ? { notes: personText(r.notes) } : {}),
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
    const more = rows.length < all.length;
    const last = rows.at(-1);
    return {
      candidatures,
      total_renvoye: candidatures.length,
      curseur_suivant: more && last ? Buffer.from(`${last.updated_at}|${last.id}`).toString("base64url") : null,
    };
  },

  render(out) {
    if (out.candidatures.length === 0) return "Aucune candidature suivie.";
    const lines = out.candidatures.map((c, i) => {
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
    });
    if (out.curseur_suivant) lines.push(`(suite : rappelle \`suivi\` avec curseur = ${out.curseur_suivant})`);
    return lines.join("\n");
  },
});
