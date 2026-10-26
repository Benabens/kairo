import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { parseEligibility } from "../../kairo/eligibility.js";
import { kindLabel } from "../../kairo/format.js";
import { opportunityDetail } from "../../kairo/queries.js";

export default defineTool({
  name: "offre",
  title: "Détail d'une offre",
  description:
    "Détail d'une offre du compte connecté : entreprise, poste, lieu, score et sa raison, échéance, lien, description, salaire, statut (ouverte / retirée) et éligibilité.",
  input: z.object({
    id: z.uuid().describe("Identifiant de l'offre (renvoyé par meilleures_offres, echeances ou chercher)."),
  }),
  output: z.object({
    id: z.string(),
    titre: z.string(),
    entreprise: z.string(),
    lieu: z.string(),
    teletravail: z.boolean(),
    type: z.string(),
    score: z.number().nullable(),
    raison_score: z.string(),
    echeance: z.string().nullable(),
    evenement: z.object({ debut: z.string().nullable(), fin: z.string().nullable() }).nullable(),
    lien: z.string(),
    description: z.string().nullable(),
    salaire: z.object({ min: z.number().nullable(), max: z.number().nullable(), devise: z.string().nullable() }).nullable(),
    source: z.string(),
    publiee_le: z.string().nullable(),
    statut_annonce: z.enum(["ouverte", "expiree"]),
    expiration: z.object({ raison: z.string().nullable(), constate_le: z.string().nullable() }).nullable(),
    eligibilite: z
      .object({
        verdict: z.enum(["ok", "a_risque", "hors_cible"]),
        libelle: z.string(),
        verifie_le: z.string().nullable(),
        points: z.array(z.object({ exigence: z.string(), statut: z.string(), niveau: z.string(), citation: z.string(), note: z.string() })),
      })
      .nullable()
      .describe("Lue telle quelle en base (jamais un verdict inventé) ; null = offre pas encore analysée."),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const row = await opportunityDetail(ctx.db, input.id);
    // Inconnue et hors de la lecture RLS du compte ne se distinguent jamais.
    if (!row) throw new KairoError("introuvable", `Offre introuvable (id inconnu, ou hors de ton compte) : ${input.id}`);
    const hasSalary = row.salary_min !== null || row.salary_max !== null;
    const hasEvent = row.starts_at !== null || row.ends_at !== null;
    const expired = row.expired_at !== null;
    const e = parseEligibility(row);
    return {
      id: row.id,
      titre: row.title,
      entreprise: row.company,
      lieu: row.location,
      teletravail: row.remote,
      type: kindLabel(row.kind),
      score: row.score,
      raison_score: row.score_reason ?? "",
      echeance: row.deadline,
      evenement: hasEvent ? { debut: row.starts_at, fin: row.ends_at } : null,
      lien: row.url ?? "",
      description: row.description,
      salaire: hasSalary ? { min: row.salary_min, max: row.salary_max, devise: row.currency } : null,
      source: row.source,
      publiee_le: row.posted_at,
      statut_annonce: expired ? ("expiree" as const) : ("ouverte" as const),
      expiration: expired ? { raison: row.expired_reason, constate_le: row.expired_at } : null,
      eligibilite: e ? { verdict: e.verdict, libelle: e.libelle, verifie_le: e.verifieLe, points: e.points } : null,
    };
  },

  render(out) {
    const lines = [
      `${out.entreprise} — ${out.titre} (${out.type})`,
      `Lieu : ${out.lieu}${out.teletravail ? " (télétravail)" : ""}`,
      `Score : ${out.score ?? "—"} — ${out.raison_score || "pas de raison enregistrée"}`,
      `Échéance de candidature : ${out.echeance ?? "aucune indiquée"}`,
      `Lien : ${out.lien}`,
    ];
    if (out.statut_annonce === "expiree") lines.push(`⚠ Offre retirée${out.expiration?.raison ? ` : ${out.expiration.raison}` : ""}.`);
    if (out.eligibilite) {
      lines.push(`Éligibilité : ${out.eligibilite.libelle}`);
      for (const p of out.eligibilite.points) {
        if (p.niveau === "ok") continue;
        lines.push(`  - [${p.niveau}] ${p.exigence}${p.note ? ` (${p.note})` : ""}`);
      }
    }
    return lines.join("\n");
  },
});
