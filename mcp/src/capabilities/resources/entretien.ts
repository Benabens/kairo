import { z } from "zod";
import { defineResourceTemplate } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { interviewLine, interviewMarkdown, listInterviews, readInterview } from "../../kairo/entretiens.js";
import { KAIRO_ICONS, MARKDOWN, RESOURCE_URI, UUID } from "../../kairo/ressources.js";
import { inline } from "../../kairo/tiers.js";

export default defineResourceTemplate({
  uriTemplate: "kairo://entretiens/{id}",
  name: "entretien",
  title: "Entretien ou test passé",
  description:
    "Fiche d'un entretien ou test noté dans Kairo : type, date, plateforme, résultat, ce que la personne en retient, exercices " +
    "(consigne, règles, pièges, à retravailler), liens, bilan de l'entraînement. Ni notes brutes, ni code des réponses, ni captures.",
  mimeType: MARKDOWN,
  icons: KAIRO_ICONS,
  annotations: { audience: ["assistant", "user"], priority: 0.6 },
  variables: z.object({ id: z.string().min(1).max(64).describe("Identifiant de l'entretien.") }),
  cache: { ttlMs: 2 * 60_000, scope: "private" },
  complete: {
    id: async (ctx, value) => {
      const rows = (await listInterviews(ctx.db, { limite: 100 })) ?? [];
      const v = value.trim().toLowerCase();
      return rows.filter((r) => r.id.startsWith(v) || r.entreprise.toLowerCase().includes(v)).map((r) => r.id);
    },
  },

  async list(ctx) {
    const rows = (await listInterviews(ctx.db, { limite: 30 })) ?? [];
    return rows.map((r) => ({
      uri: RESOURCE_URI.entretien(r.id),
      name: `entretien-${r.id.slice(0, 8)}`,
      title: inline(interviewLine(r), 160),
    }));
  },

  async read(ctx, vars, uri) {
    if (!UUID.test(vars.id)) throw new KairoError("introuvable", "Entretien introuvable pour ce compte.");
    return [{ uri, mimeType: MARKDOWN, text: interviewMarkdown(await readInterview(ctx.db, vars.id)) }];
  },
});
