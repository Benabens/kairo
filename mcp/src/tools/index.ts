import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fail, ok } from "../mcp-result.js";
import * as chercher from "./chercher.js";
import * as echeances from "./echeances.js";
import * as meilleuresOffres from "./meilleures-offres.js";
import * as offre from "./offre.js";
import * as suivi from "./suivi.js";

/** Les 5 outils de lecture v1 (docs : mcp/README.md). Écriture : prévue, pas implémentée (brief). */
export function registerTools(server: McpServer, sb: SupabaseClient): void {
  server.registerTool(
    meilleuresOffres.name,
    {
      title: "Meilleures offres",
      description: "Les offres les mieux notées du compte connecté (filtres : type, pays, entreprise, score minimum, limite).",
      inputSchema: meilleuresOffres.inputShape,
      outputSchema: meilleuresOffres.outputShape,
    },
    async (args) => {
      try {
        const out = await meilleuresOffres.run(sb, args);
        return ok(meilleuresOffres.humanText(out), out);
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    offre.name,
    {
      title: "Détail d'une offre",
      description: "Détail d'une offre du compte connecté : entreprise, poste, lieu, score, échéance, lien, éligibilité.",
      inputSchema: offre.inputShape,
      outputSchema: offre.outputShape,
    },
    async (args) => {
      try {
        const out = await offre.run(sb, args);
        if (!out) return fail(`Offre introuvable (id inconnu, ou hors de ton compte) : ${args.id}`);
        return ok(offre.humanText(out), out);
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    echeances.name,
    {
      title: "Échéances à venir",
      description: "Offres du compte dont la date limite de candidature tombe dans les N prochains jours, triées par échéance.",
      inputSchema: echeances.inputShape,
      outputSchema: echeances.outputShape,
    },
    async (args) => {
      try {
        const out = await echeances.run(sb, args);
        return ok(echeances.humanText(out), out);
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    suivi.name,
    {
      title: "Suivi des candidatures",
      description: "Candidatures en cours du compte (hors ignorées) avec leur statut, la dernière réponse et les dates.",
      inputSchema: suivi.inputShape,
      outputSchema: suivi.outputShape,
    },
    async (args) => {
      try {
        const out = await suivi.run(sb, args);
        return ok(suivi.humanText(out), out);
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    chercher.name,
    {
      title: "Recherche libre",
      description: "Recherche texte libre sur les offres du compte (titre, entreprise).",
      inputSchema: chercher.inputShape,
      outputSchema: chercher.outputShape,
    },
    async (args) => {
      try {
        const out = await chercher.run(sb, args);
        return ok(chercher.humanText(out), out);
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );
}
