import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { idTag, weekday } from "../../kairo/format.js";
import { PAS_ENCORE } from "../../kairo/lecture.js";
import { LEVIER_KINDS, LEVIER_STATUSES, listLeviers } from "../../kairo/leviers.js";
import { inline } from "../../kairo/tiers.js";

export default defineTool({
  name: "activites_hors_candidatures",
  aliases: ["leviers"],
  title: "List my activities outside applications (competitions, research, projects, courses)",
  description:
    "Liste ce que la personne fait EN DEHORS de ses candidatures pour renforcer son dossier — compétitions, recherche en labo, " +
    "préparation de tests, projets, cours (page Leviers de l'app) — avec leur statut et leur prochaine échéance. " +
    "Par défaut : ceux pas commencés ou en cours.",
  input: z.object({
    statut: z
      .enum(["actifs", "tous", ...LEVIER_STATUSES])
      .optional()
      .describe("actifs (défaut) = todo + doing ; todo = pas commencé, doing = en cours, done = fait, dropped = abandonné, tous."),
    type: z.enum(LEVIER_KINDS).optional().describe("competition, research, test_prep, project, course."),
    limite: z.number().int().min(1).max(100).optional().describe("Nombre au plus (défaut 30)."),
  }),
  output: z.object({
    disponible: z.boolean().describe("false = la page Leviers n'est pas encore ouverte sur ce compte."),
    leviers: z.array(
      z.object({
        id: z.string(),
        titre: z.string(),
        type: z.string(),
        statut: z.string(),
        prochaine_echeance: z
          .object({ jour: z.string().nullable(), quoi: z.string().nullable(), jours_restants: z.number().int().nullable() })
          .nullable(),
        lien: z.string().nullable(),
        note: z.string().nullable(),
        sert_pour_entreprises: z.array(z.string()),
        sert_pour_candidatures: z.number().int(),
        offre: z.object({ id: z.string(), titre: z.string(), entreprise: z.string() }).nullable(),
        entretien_id: z.string().nullable(),
      }),
    ),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const rows = await listLeviers(ctx.db, { ...input, limite: input.limite ?? 30 }, ctx.clock.today());
    return rows === null ? { disponible: false, leviers: [] } : { disponible: true, leviers: rows };
  },

  render(out) {
    if (!out.disponible) return PAS_ENCORE("Les leviers");
    if (out.leviers.length === 0) return "Aucun levier pour ces filtres.";
    return out.leviers
      .map((l, i) => {
        const e = l.prochaine_echeance;
        const due = e
          ? ` · prochaine échéance ${e.jour ? `${weekday(e.jour)} ${e.jour}${e.jours_restants !== null ? ` (J${e.jours_restants >= 0 ? "-" : "+"}${Math.abs(e.jours_restants)})` : ""}` : "sans date"}${e.quoi ? ` : ${e.quoi}` : ""}`
          : "";
        const pour = l.sert_pour_entreprises.length ? ` · sert pour ${l.sert_pour_entreprises.join(", ")}` : "";
        return `${i + 1}. ${inline(l.titre)} — ${l.type}, ${l.statut}${due}${pour}${idTag(l.id)}`;
      })
      .join("\n");
  },
});
