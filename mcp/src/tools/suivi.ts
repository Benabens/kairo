import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { APPLICATION_STATUS_LABELS, reponseOf } from "../kairo/labels.js";
import { trackedApplications } from "../kairo/queries.js";

export const name = "suivi";

export const inputShape = {
  limite: z.number().int().min(1).max(200).optional().describe("Nombre de candidatures au plus (défaut 50, max 200)."),
};

const offreRefShape = z.object({ id: z.string(), titre: z.string(), entreprise: z.string(), lieu: z.string(), lien: z.string() });

export const outputShape = {
  candidatures: z.array(
    z.object({
      id: z.string(),
      statut: z.string(),
      reponse: z.enum(["oui", "non", "en_attente"]),
      candidate_le: z.string().nullable(),
      dernier_contact_le: z.string().nullable(),
      prochaine_echeance: z.string().nullable(),
      notes: z.string().nullable(),
      offre: offreRefShape.nullable(),
    }),
  ),
  total_renvoye: z.number(),
};

export interface Input {
  limite?: number;
}

export interface SuiviItem {
  id: string;
  statut: string;
  reponse: "oui" | "non" | "en_attente";
  candidate_le: string | null;
  dernier_contact_le: string | null;
  prochaine_echeance: string | null;
  notes: string | null;
  offre: { id: string; titre: string; entreprise: string; lieu: string; lien: string } | null;
}

export interface Output {
  candidatures: SuiviItem[];
  total_renvoye: number;
}

export async function run(sb: SupabaseClient, input: Input): Promise<Output> {
  const rows = await trackedApplications(sb, input.limite ?? 50);
  const candidatures = rows.map((r) => ({
    id: r.id,
    statut: APPLICATION_STATUS_LABELS[r.status] ?? r.status,
    reponse: reponseOf(r.status),
    candidate_le: r.applied_at,
    dernier_contact_le: r.last_contact_at,
    prochaine_echeance: r.next_action_date ?? r.next_due_at,
    notes: r.notes,
    offre: r.opportunity
      ? { id: r.opportunity.id, titre: r.opportunity.title, entreprise: r.opportunity.company, lieu: r.opportunity.location, lien: r.opportunity.url ?? "" }
      : null,
  }));
  return { candidatures, total_renvoye: candidatures.length };
}

export function humanText(out: Output): string {
  if (out.candidatures.length === 0) return "Aucune candidature suivie.";
  return out.candidatures
    .map((c, i) => {
      const o = c.offre;
      const titre = o ? `${o.entreprise} — ${o.titre}` : "(offre indisponible)";
      const dates = [
        c.candidate_le ? `candidaté le ${String(c.candidate_le).slice(0, 10)}` : null,
        c.prochaine_echeance ? `prochaine échéance ${String(c.prochaine_echeance).slice(0, 10)}` : null,
      ]
        .filter(Boolean)
        .join(", ");
      const reponse = String(c.reponse).replace(/_/g, " ");
      return `${i + 1}. ${titre} — ${c.statut} (réponse : ${reponse})${dates ? ` — ${dates}` : ""}`;
    })
    .join("\n");
}
