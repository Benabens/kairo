/**
 * Aide commune aux outils d'écriture (module B) — fichier privé du dossier (`_*.ts` : jamais chargé
 * comme capacité). Règles (ARCHITECTURE.md § 8 et § 13 B) :
 *
 * - toute écriture visible est CONFIRMÉE par la personne (`ctx.input.elicit`) ;
 * - aucune écriture avant cette confirmation (la capacité est ré-exécutée depuis le début à chaque
 *   tour d'élicitation : tout ce qui précède `confirmer()` doit être une lecture) ;
 * - le paywall est vérifié AVANT de poser la question (inutile de faire confirmer ce que la base refusera).
 */
import { z } from "zod";
import type { Ctx } from "../../core/context.js";
import { KairoError } from "../../core/errors.js";
import type { Changement } from "../../core/interaction.js";
import { APPLICATION_STATUS_LABELS } from "../../kairo/labels.js";
import { inline } from "../../kairo/tiers.js";

/** Formulaire de confirmation : une seule case (objet plat de primitives, contrainte de l'élicitation). */
export const CONFIRMATION = z.object({
  confirmer: z.boolean().describe("Coche pour confirmer. Laisser décoché = ne rien faire."),
});

export type Decision = "confirme" | "refuse";

/**
 * Demande la confirmation. `accept` + case cochée → « confirme » ; tout le reste (case décochée,
 * `decline`, `cancel`) → « refuse » : rien n'est écrit. Réponse invalide → reposée par le moteur.
 * Client sans élicitation : `confirme: true` vaut la case cochée ; sans lui, le moteur rend un
 * aperçu (`apercu` : avant → après, ligne par ligne) et l'outil s'arrête ici (core/confirmation.ts).
 */
export async function confirmer(ctx: Ctx, message: string, apercu?: Changement[]): Promise<Decision> {
  const r = await ctx.input.elicit("confirmer", {
    message,
    schema: CONFIRMATION,
    confirmation: { accepte: { confirmer: true } },
    ...(apercu && { apercu }),
  });
  return r.action === "accept" && r.content.confirmer === true ? "confirme" : "refuse";
}

/**
 * Identifiant d'offre / de candidature : un UUID (ce que rendent les outils de lecture). Pas de
 * `.transform()` : non représentable en JSON Schema, le registre refuserait de démarrer.
 */
export const uuidArg = (what: string) =>
  z
    .string()
    .trim()
    .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, `${what} : identifiant invalide`);

/** Libellé lisible d'une offre (« Entreprise — Intitulé »), jamais un id. */
export function offerLabel(o: { company: string; title: string } | null | undefined): string {
  return o ? `${inline(o.company)} — ${inline(o.title)}` : "(offre indisponible)";
}

export function stepLabel(status: string): string {
  return APPLICATION_STATUS_LABELS[status] ?? status;
}

/** Offre retirée : on ne pousse pas la personne à investir dessus (les fiches de l'app le disent aussi). */
export function refuseExpired(o: { expired_at: string | null } | null): void {
  if (o?.expired_at) {
    throw new KairoError("entree_invalide", "Cette offre a été retirée par l'employeur : Kairo ne la remet pas dans ton Pipeline.");
  }
}

/** Résumé d'une candidature renvoyé par les outils d'écriture (sortie structurée commune). */
export const candidatureRef = z.object({
  id: z.string().describe("Identifiant de la candidature (pour `changer_etape`, `noter_candidature`, `preparer_candidature`)."),
  etape: z.string().describe("Étape du Pipeline, en français."),
  offre: z.object({ id: z.string(), titre: z.string(), entreprise: z.string() }).nullable(),
});
