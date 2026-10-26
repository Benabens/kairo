import { z } from "zod";
import { defineResourceTemplate } from "../../core/capability.js";
import {
  companyMarkdown,
  completeCompanies,
  KAIRO_ICONS,
  MARKDOWN,
  RESOURCE_URI,
  readCompanyHistory,
  recentCompanies,
} from "../../kairo/ressources.js";

export default defineResourceTemplate({
  uriTemplate: "kairo://entreprises/{nom}",
  name: "entreprise",
  title: "Historique chez une entreprise",
  description:
    "Ce que le compte a déjà fait chez une entreprise : candidatures et jusqu'où elles sont allées, entretiens notés, prochains rendez-vous, " +
    "offres ouvertes, délai noté, rang dans ses cibles. Aucun effet sur les notes. `nom` = nom de l'entreprise (encodé dans l'URI).",
  mimeType: MARKDOWN,
  icons: KAIRO_ICONS,
  annotations: { audience: ["assistant", "user"], priority: 0.6 },
  variables: z.object({ nom: z.string().min(1).max(200).describe("Nom de l'entreprise, encodé (RFC 6570).") }),
  cache: { ttlMs: 2 * 60_000, scope: "private" },
  complete: {
    nom: (ctx, value) => completeCompanies(ctx.db, ctx.log, value),
  },

  async list(ctx) {
    const names = await recentCompanies(ctx.db, 30);
    return names.map((name) => ({ uri: RESOURCE_URI.entreprise(name), name, title: `Historique — ${name}` }));
  },

  async read(ctx, vars, uri) {
    const history = await readCompanyHistory(ctx.db, ctx.log, vars.nom, ctx.clock.today());
    return [{ uri, mimeType: MARKDOWN, text: companyMarkdown(history) }];
  },
});
