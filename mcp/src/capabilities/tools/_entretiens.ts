/**
 * Aide commune aux outils de rattachement d'un entretien (`rattacher_entretien`,
 * `detacher_entretien`, `entretiens_a_rattacher`) — fichier privé du dossier (`_*.ts` : jamais
 * chargé comme capacité). Tout texte de la personne passe par `inline` (une ligne, bornée).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { KairoError } from "../../core/errors.js";
import { KIND_FR } from "../../kairo/entretiens.js";
import { type InterviewRow, type LinkApplicationRow, linkApplicationById } from "../../kairo/rattachement.js";
import { inline } from "../../kairo/tiers.js";
import { stepLabel } from "./_ecriture.js";

export const entretienRef = z.object({
  id: z.string().describe("Identifiant de l'entretien."),
  entreprise: z.string(),
  type: z.string().describe("Test en ligne, entretien technique, dernier tour…"),
  date: z.string().describe("AAAA-MM-JJ"),
});

export function entretienOf(i: InterviewRow): z.infer<typeof entretienRef> {
  return { id: i.id, entreprise: inline(i.company, 200), type: KIND_FR[i.kind] ?? "Autre", date: i.held_on };
}

/** « Infosys — Entretien technique du 2026-10-27 ». */
export function entretienLabel(i: Pick<InterviewRow, "company" | "kind" | "held_on">): string {
  return `${inline(i.company, 120)} — ${KIND_FR[i.kind] ?? "Entretien"} du ${i.held_on}`;
}

/** Résumé d'une candidature (sortie `candidatureRef`), à l'étape donnée. */
export function candidatureOf(app: Pick<LinkApplicationRow, "id" | "status" | "opportunity">, status = app.status) {
  const o = app.opportunity;
  return {
    id: app.id,
    etape: stepLabel(status),
    offre: o ? { id: o.id, titre: inline(o.title, 200), entreprise: inline(o.company, 200) } : null,
  };
}

/** La candidature d'un lien existant ; null si elle n'est plus lisible (supprimée, hors du compte). */
export async function linkedApplication(sb: SupabaseClient, id: string | null): Promise<LinkApplicationRow | null> {
  if (!id) return null;
  try {
    return await linkApplicationById(sb, id);
  } catch (err) {
    if (err instanceof KairoError && err.code === "introuvable") return null;
    throw err;
  }
}
