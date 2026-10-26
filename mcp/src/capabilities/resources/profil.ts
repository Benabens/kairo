import { defineResource } from "../../core/capability.js";
import { KAIRO_ICONS, MARKDOWN, profileMarkdown, RESOURCE_URI, readSearchProfile } from "../../kairo/ressources.js";

export default defineResource({
  uri: RESOURCE_URI.profil,
  name: "profil",
  title: "Profil de recherche",
  description:
    "Réglages de recherche du compte Kairo : accroche, mots-clés, lieux, niveau d'études, début possible, langues, entreprises cibles (rêve / cible). " +
    "Sans identité, coordonnées, droit au travail ni document.",
  mimeType: MARKDOWN,
  icons: KAIRO_ICONS,
  annotations: { audience: ["assistant", "user"], priority: 0.8 },
  // Change rarement (Réglages) ; 10 min, propre au compte.
  cache: { ttlMs: 10 * 60_000, scope: "private" },

  async read(ctx) {
    const profile = await readSearchProfile(ctx.db, ctx.log);
    return [{ uri: RESOURCE_URI.profil, mimeType: MARKDOWN, text: profileMarkdown(profile) }];
  },
});
