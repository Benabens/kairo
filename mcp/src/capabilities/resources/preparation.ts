import { z } from "zod";
import { defineResourceTemplate } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { preparationMarkdown, prepCompanyNames, readPreparation } from "../../kairo/prep.js";
import { decodeCompanyVar, foldText, KAIRO_ICONS, MARKDOWN, RESOURCE_URI } from "../../kairo/ressources.js";

export default defineResourceTemplate({
  uriTemplate: "kairo://preparation/{entreprise}",
  name: "preparation",
  title: "Préparation d'entretien d'une entreprise",
  description:
    "Fiche du catalogue de préparation de Kairo : processus tour par tour, chaque fait « officiel » ou « retours de candidats » " +
    "(jamais confondus), exercices d'entraînement, ressources ; plus les tours déjà passés et le plan du compte.",
  mimeType: MARKDOWN,
  icons: KAIRO_ICONS,
  annotations: { audience: ["assistant", "user"], priority: 0.5 },
  variables: z.object({ entreprise: z.string().min(1).max(200).describe("Nom de l'entreprise, encodé (RFC 6570).") }),
  cache: { ttlMs: 5 * 60_000, scope: "private" },
  complete: {
    entreprise: async (_ctx, value) => {
      const v = foldText(value.trim());
      return prepCompanyNames().filter((n) => foldText(n).includes(v));
    },
  },

  async list() {
    return prepCompanyNames().map((name) => ({
      uri: RESOURCE_URI.preparation(name),
      name: `preparation-${name}`,
      title: `Préparation — ${name}`,
    }));
  },

  async read(ctx, vars, uri) {
    const p = await readPreparation(ctx.db, decodeCompanyVar(vars.entreprise));
    if (!p) throw new KairoError("introuvable", "Le catalogue de préparation n'a pas de fiche pour cette entreprise.");
    return [{ uri, mimeType: MARKDOWN, text: preparationMarkdown(p) }];
  },
});
