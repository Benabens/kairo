import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { bestOpportunities } from "../kairo/queries.js";
import { summaryLine, summaryOf, type OpportunitySummary } from "../kairo/format.js";
import { KIND_VALUES, resolveKind } from "../kairo/labels.js";

export const name = "meilleures_offres";

export const inputShape = {
  type: z
    .string()
    .optional()
    .describe(`Filtre par type d'offre (FR ou EN) : ${KIND_VALUES.join(", ")}, ou leurs noms français (stage, emploi, bourse…).`),
  pays: z
    .string()
    .optional()
    .describe("Filtre sur le lieu : pays (FR/EN/code ISO, ex. Suisse, Switzerland, CH) ou ville, insensible à la casse et aux accents."),
  entreprise: z.string().optional().describe("Filtre texte sur le nom de l'entreprise (insensible à la casse)."),
  score_min: z
    .number()
    .int()
    .min(0)
    .max(100)
    .optional()
    .describe("Score minimum (0-100). Par défaut 1 : écarte les offres jamais notées ou écartées par les règles."),
  limite: z.number().int().min(1).max(100).optional().describe("Nombre d'offres au plus (défaut 20, max 100)."),
};

export const outputShape = {
  offres: z.array(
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
  type?: string;
  pays?: string;
  entreprise?: string;
  score_min?: number;
  limite?: number;
}

export interface Output {
  offres: OpportunitySummary[];
  total_renvoye: number;
}

export async function run(sb: SupabaseClient, input: Input): Promise<Output> {
  let kind: string | undefined;
  if (input.type) {
    const resolved = resolveKind(input.type);
    if (!resolved) throw new Error(`Type d'offre inconnu : « ${input.type} » (attendu : ${KIND_VALUES.join(", ")}, ou leur nom français).`);
    kind = resolved;
  }
  const rows = await bestOpportunities(sb, {
    kind,
    pays: input.pays,
    entreprise: input.entreprise,
    scoreMin: input.score_min ?? 1,
    limite: input.limite ?? 20,
  });
  const offres = rows.map(summaryOf);
  return { offres, total_renvoye: offres.length };
}

export function humanText(out: Output): string {
  if (out.offres.length === 0) return "Aucune offre ne correspond à ces filtres.";
  return out.offres.map((o, i) => `${i + 1}. ${summaryLine(o)}`).join("\n");
}
