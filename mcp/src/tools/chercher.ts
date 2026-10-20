import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { summaryLine, summaryOf, type OpportunitySummary } from "../kairo/format.js";
import { searchOpportunities } from "../kairo/queries.js";

export const name = "chercher";

export const inputShape = {
  texte: z.string().min(2).describe("Texte libre — chaque mot doit apparaître dans le titre ou l'entreprise."),
  pays: z
    .string()
    .optional()
    .describe("Filtre sur le lieu : pays (FR/EN/code ISO, ex. Suisse, Switzerland, CH) ou ville, insensible à la casse et aux accents."),
  limite: z.number().int().min(1).max(100).optional().describe("Nombre de résultats au plus (défaut 20, max 100)."),
};

export const outputShape = {
  resultats: z.array(
    z.object({
      id: z.string(),
      titre: z.string(),
      entreprise: z.string(),
      lieu: z.string(),
      teletravail: z.boolean(),
      type: z.string(),
      score: z.number().nullable(),
      raison_score: z.string(),
      echeance: z.string().nullable(),
      lien: z.string(),
    }),
  ),
  total_renvoye: z.number(),
};

export interface Input {
  texte: string;
  pays?: string;
  limite?: number;
}

export interface Output {
  resultats: OpportunitySummary[];
  total_renvoye: number;
}

export async function run(sb: SupabaseClient, input: Input): Promise<Output> {
  const rows = await searchOpportunities(sb, input.texte, input.limite ?? 20, input.pays);
  const resultats = rows.map(summaryOf);
  return { resultats, total_renvoye: resultats.length };
}

export function humanText(out: Output): string {
  if (out.resultats.length === 0) return "Aucun résultat.";
  return out.resultats.map((o, i) => `${i + 1}. ${summaryLine(o)}`).join("\n");
}
