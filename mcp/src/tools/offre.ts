import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { parseEligibility, type Eligibility } from "../kairo/eligibility.js";
import { kindLabel } from "../kairo/format.js";
import { opportunityDetail } from "../kairo/queries.js";

export const name = "offre";

export const inputShape = {
  id: z.string().uuid().describe("Identifiant de l'offre (renvoyé par meilleures_offres, echeances ou chercher)."),
};

export const outputShape = {
  id: z.string(),
  titre: z.string(),
  entreprise: z.string(),
  lieu: z.string(),
  teletravail: z.boolean(),
  type: z.string(),
  score: z.number().nullable(),
  raison_score: z.string(),
  echeance: z.string().nullable(),
  evenement: z.object({ debut: z.string().nullable(), fin: z.string().nullable() }).nullable(),
  lien: z.string(),
  description: z.string().nullable(),
  salaire: z.object({ min: z.number().nullable(), max: z.number().nullable(), devise: z.string().nullable() }).nullable(),
  source: z.string(),
  publiee_le: z.string().nullable(),
  statut_annonce: z.enum(["ouverte", "expiree"]),
  expiration: z.object({ raison: z.string().nullable(), constate_le: z.string().nullable() }).nullable(),
  eligibilite: z
    .object({
      verdict: z.enum(["ok", "a_risque", "hors_cible"]),
      libelle: z.string(),
      verifie_le: z.string().nullable(),
      points: z.array(
        z.object({ exigence: z.string(), statut: z.string(), niveau: z.string(), citation: z.string(), note: z.string() }),
      ),
    })
    .nullable(),
};

export interface Input {
  id: string;
}

function eligibiliteOut(e: Eligibility | null) {
  if (!e) return null;
  return { verdict: e.verdict, libelle: e.libelle, verifie_le: e.verifieLe, points: e.points };
}

export type Output = {
  [K in keyof typeof outputShape]: ReturnType<(typeof outputShape)[K]["parse"]>;
};

/** `null` = offre introuvable (id inconnu, ou hors de la lecture RLS du compte). */
export async function run(sb: SupabaseClient, input: Input): Promise<Output | null> {
  const row = await opportunityDetail(sb, input.id);
  if (!row) return null;
  const hasSalary = row.salary_min !== null || row.salary_max !== null;
  const hasEvent = row.starts_at !== null || row.ends_at !== null;
  const expired = row.expired_at !== null;
  return {
    id: row.id,
    titre: row.title,
    entreprise: row.company,
    lieu: row.location,
    teletravail: row.remote,
    type: kindLabel(row.kind),
    score: row.score,
    raison_score: row.score_reason ?? "",
    echeance: row.deadline,
    evenement: hasEvent ? { debut: row.starts_at, fin: row.ends_at } : null,
    lien: row.url ?? "",
    description: row.description,
    salaire: hasSalary ? { min: row.salary_min, max: row.salary_max, devise: row.currency } : null,
    source: row.source,
    publiee_le: row.posted_at,
    statut_annonce: expired ? "expiree" : "ouverte",
    expiration: expired ? { raison: row.expired_reason, constate_le: row.expired_at } : null,
    eligibilite: eligibiliteOut(parseEligibility(row)),
  };
}

export function humanText(out: Output): string {
  const lines = [
    `${out.entreprise} — ${out.titre} (${out.type})`,
    `Lieu : ${out.lieu}${out.teletravail ? " (télétravail)" : ""}`,
    `Score : ${out.score ?? "—"} — ${out.raison_score || "pas de raison enregistrée"}`,
    `Échéance de candidature : ${out.echeance ?? "aucune indiquée"}`,
    `Lien : ${out.lien}`,
  ];
  if (out.statut_annonce === "expiree") lines.push(`⚠ Offre retirée${out.expiration?.raison ? ` : ${out.expiration.raison}` : ""}.`);
  if (out.eligibilite) {
    lines.push(`Éligibilité : ${out.eligibilite.libelle}`);
    for (const p of out.eligibilite.points) {
      if (p.niveau === "ok") continue;
      lines.push(`  - [${p.niveau}] ${p.exigence}${p.note ? ` (${p.note})` : ""}`);
    }
  }
  return lines.join("\n");
}
