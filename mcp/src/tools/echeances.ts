import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { daysBetween, summaryLine, summaryOf, todayIso, type OpportunitySummary } from "../kairo/format.js";
import { upcomingDeadlines } from "../kairo/queries.js";

export const name = "echeances";

export const inputShape = {
  jours: z.number().int().min(1).max(365).optional().describe("Fenêtre en jours à partir d'aujourd'hui (défaut 14)."),
  pays: z
    .string()
    .optional()
    .describe("Filtre sur le lieu : pays (FR/EN/code ISO, ex. Suisse, Switzerland, CH) ou ville, insensible à la casse et aux accents."),
  limite: z.number().int().min(1).max(100).optional().describe("Nombre d'offres au plus (défaut 50, max 100)."),
};

export const outputShape = {
  echeances: z.array(
    z.object({
      id: z.string(),
      titre: z.string(),
      entreprise: z.string(),
      lieu: z.string(),
      teletravail: z.boolean(),
      type: z.string(),
      score: z.number().nullable(),
      raison_score: z.string(),
      echeance: z.string(),
      jours_restants: z.number(),
      lien: z.string(),
    }),
  ),
  total_renvoye: z.number(),
};

export interface Input {
  jours?: number;
  pays?: string;
  limite?: number;
}

export interface EcheanceItem extends OpportunitySummary {
  echeance: string;
  jours_restants: number;
}

export interface Output {
  echeances: EcheanceItem[];
  total_renvoye: number;
}

export async function run(sb: SupabaseClient, input: Input): Promise<Output> {
  const today = todayIso();
  const rows = await upcomingDeadlines(sb, { jours: input.jours ?? 14, limite: input.limite ?? 50, today, pays: input.pays });
  const echeances = rows.map((row) => {
    const s = summaryOf(row);
    // `deadline` n'est jamais null ici (filtré en base) : non-null assertion justifiée.
    return { ...s, echeance: row.deadline as string, jours_restants: daysBetween(today, row.deadline as string) };
  });
  return { echeances, total_renvoye: echeances.length };
}

export function humanText(out: Output): string {
  if (out.echeances.length === 0) return "Aucune échéance dans la fenêtre demandée.";
  return out.echeances
    .map((o, i) => `${i + 1}. ${summaryLine(o, `J-${o.jours_restants}`)}`)
    .join("\n");
}
