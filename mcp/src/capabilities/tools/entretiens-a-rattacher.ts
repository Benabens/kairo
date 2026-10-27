import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KIND_FR } from "../../kairo/entretiens.js";
import { idTag } from "../../kairo/format.js";
import { PAS_ENCORE } from "../../kairo/lecture.js";
import { trackedBriefs, unlinkedInterviews } from "../../kairo/rattachement.js";
import { aliasGroups, keysOf } from "../../kairo/recandidature.js";
import { companyKey, personText } from "../../kairo/ressources.js";
import { inline } from "../../kairo/tiers.js";
import { stepLabel } from "./_ecriture.js";

const candidate = z.object({
  candidature_id: z.string().describe("Pour `rattacher_entretien`."),
  entreprise: z.string(),
  titre: z.string(),
  etape: z.string().describe("Étape du Pipeline, en français."),
  raison: z.string().describe("« même nom » ou « alias du Réseau » — jamais une ressemblance."),
});

export default defineTool({
  name: "entretiens_a_rattacher",
  title: "Entretiens à rattacher",
  description:
    "Les entretiens et tests notés dans Kairo (page Entretiens) qui ne sont rattachés à AUCUNE candidature, chacun avec les " +
    "candidatures suivies de la même entreprise (nom normalisé identique ou alias explicite du Réseau, jamais une ressemblance). " +
    "Pour rattacher : `rattacher_entretien` avec l'identifiant de l'entretien et celui de la candidature.",
  input: z.object({
    entreprise: z.string().max(200).optional().describe("Seulement les entretiens de cette entreprise (nom normalisé ou alias explicite)."),
    limite: z.number().int().min(1).max(50).optional().describe("Nombre d'entretiens au plus (défaut 20)."),
  }),
  output: z.object({
    disponible: z.boolean().describe("false = la page Entretiens n'est pas encore ouverte sur ce compte."),
    entretiens: z.array(
      z.object({
        id: z.string().describe("Pour `rattacher_entretien`."),
        entreprise: z.string(),
        poste: z.string().nullable(),
        intitule: z.string().nullable(),
        type: z.string(),
        date: z.string().describe("AAAA-MM-JJ"),
        candidatures: z.array(candidate).describe("Vide = aucune candidature suivie chez cette entreprise."),
      }),
    ),
    entreprises_suivies: z
      .array(z.string())
      .describe("Rempli seulement quand un entretien n'a aucune candidature : les entreprises suivies, nom exact."),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const limite = input.limite ?? 20;
    const rows = await unlinkedInterviews(ctx.db, 1000);
    if (rows === null) return { disponible: false, entretiens: [], entreprises_suivies: [] };
    const [groups, tracked] = await Promise.all([aliasGroups(ctx.db), trackedBriefs(ctx.db)]);
    const wanted = input.entreprise ? new Set(keysOf(input.entreprise, groups)) : null;
    const entretiens = rows
      .filter((r) => !wanted || wanted.has(companyKey(r.company)))
      .slice(0, limite)
      .map((r) => {
        const own = companyKey(r.company);
        const keys = new Set(keysOf(r.company, groups));
        const candidatures = tracked.flatMap((a) => {
          const o = a.opportunity;
          if (!o || !keys.has(companyKey(o.company))) return [];
          return [
            {
              candidature_id: a.id,
              entreprise: inline(o.company, 200),
              titre: inline(o.title, 200),
              etape: stepLabel(a.status),
              raison: companyKey(o.company) === own ? "même nom" : "alias du Réseau",
            },
          ];
        });
        return {
          id: r.id,
          entreprise: inline(r.company, 200),
          poste: personText(r.role, 200),
          intitule: personText(r.title, 200),
          type: KIND_FR[r.kind] ?? "Autre",
          date: r.held_on,
          candidatures,
        };
      });
    const orphan = entretiens.some((e) => e.candidatures.length === 0);
    const entreprises_suivies = orphan
      ? [...new Set(tracked.flatMap((a) => (a.opportunity ? [inline(a.opportunity.company, 200)] : [])))]
          .sort((a, b) => a.localeCompare(b, "fr"))
          .slice(0, 100)
      : [];
    return { disponible: true, entretiens, entreprises_suivies };
  },

  render(out) {
    if (!out.disponible) return PAS_ENCORE("Les entretiens");
    if (out.entretiens.length === 0) return "Tous les entretiens notés dans Kairo sont rattachés à une candidature.";
    const lines = out.entretiens.map((e, i) => {
      const head = `${i + 1}. ${e.date} · ${e.entreprise} — ${e.type}${e.intitule ? ` (${e.intitule})` : ""}${idTag(e.id)}`;
      const cands = e.candidatures.length
        ? e.candidatures.map((c) => `   → ${c.entreprise} — ${c.titre} (${c.etape}, ${c.raison})${idTag(c.candidature_id)}`)
        : ["   → aucune candidature suivie chez cette entreprise"];
      return [head, ...cands].join("\n");
    });
    if (out.entreprises_suivies.length) lines.push(`Entreprises suivies (nom exact) : ${out.entreprises_suivies.join(", ")}.`);
    return lines.join("\n");
  },
});
