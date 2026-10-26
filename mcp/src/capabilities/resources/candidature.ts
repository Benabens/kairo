import { z } from "zod";
import { defineResourceTemplate } from "../../core/capability.js";
import {
  applicationMarkdown,
  applicationTitle,
  completeApplicationIds,
  KAIRO_ICONS,
  MARKDOWN,
  RESOURCE_URI,
  readApplicationSheet,
  recentApplications,
} from "../../kairo/ressources.js";

export default defineResourceTemplate({
  uriTemplate: "kairo://candidatures/{id}",
  name: "candidature",
  title: "Fiche d'une candidature",
  description:
    "Fiche Markdown d'une candidature du Pipeline : étape, dates, prochaine action, notes de la personne (coordonnées retirées), étapes passées, " +
    "rendez-vous à venir, lien vers l'offre. Jamais le dossier de candidature ni un document. `id` = identifiant de la candidature.",
  mimeType: MARKDOWN,
  icons: KAIRO_ICONS,
  annotations: { audience: ["assistant", "user"], priority: 0.7 },
  variables: z.object({ id: z.uuid().describe("Identifiant de la candidature.") }),
  // Change à chaque déplacement de carte : 1 min.
  cache: { ttlMs: 60_000, scope: "private" },
  complete: {
    id: (ctx, value) => completeApplicationIds(ctx.db, value),
  },

  async list(ctx) {
    const rows = await recentApplications(ctx.db, 30);
    return rows.map((a) => ({ uri: RESOURCE_URI.candidature(a.id), name: applicationTitle(a), title: applicationTitle(a) }));
  },

  async read(ctx, vars, uri) {
    const sheet = await readApplicationSheet(ctx.db, ctx.log, vars.id);
    return [{ uri, mimeType: MARKDOWN, text: applicationMarkdown(sheet) }];
  },
});
