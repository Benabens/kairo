import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { addActivity, assertWriteAccess, candidatureById, stableUuid, updateStatus, WRITABLE_STATUSES } from "../../kairo/ecritures.js";
import { candidatureRef, confirmer, offerLabel, stepLabel, uuidArg } from "./_ecriture.js";

/** Étapes acceptées en entrée : valeur du schéma ou libellé FR de la colonne (insensible à la casse et aux accents). */
const ALIASES: Record<string, (typeof WRITABLE_STATUSES)[number]> = {
  saved: "saved",
  repere: "saved",
  wishlist: "saved",
  applied: "applied",
  candidate: "applied",
  postule: "applied",
  followed_up: "followed_up",
  relance: "followed_up",
  replied: "replied",
  reponse: "replied",
  interview: "interview",
  entretien: "interview",
  offer: "offer",
  offre: "offer",
  rejected: "rejected",
  refuse: "rejected",
  ghosted: "ghosted",
  "sans nouvelles": "ghosted",
};

function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .trim()
    .toLowerCase();
}

export default defineTool({
  name: "changer_etape",
  title: "Changer l'étape d'une candidature",
  description:
    "Déplace une candidature du Pipeline vers une autre étape (Repéré, Candidaté, Relancé, Réponse, Entretien, Offre, " +
    "Refusé, Sans nouvelles), comme un glisser-déposer dans l'app. Demande d'abord la confirmation de la personne. " +
    "Pour écarter une offre, utiliser `mettre_de_cote`. N'envoie rien à l'employeur.",
  input: z.object({
    candidature_id: uuidArg("candidature_id").describe("Identifiant de la candidature (rendu par `suivi`)."),
    etape: z
      .string()
      .trim()
      .min(1)
      .describe("Étape cible : saved / applied / followed_up / replied / interview / offer / rejected / ghosted, ou son libellé FR."),
  }),
  output: z.object({
    statut: z.enum(["deplacee", "deja_a_cette_etape", "refusee"]).describe("refusee = la personne n'a pas confirmé : rien n'a été écrit."),
    candidature: candidatureRef,
    etape_precedente: z.string(),
    message: z.string(),
  }),
  // Écrase l'étape précédente (tracée dans la timeline) ; rejouer la même étape ne change plus rien.
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, { candidature_id, etape }) {
    const target = ALIASES[fold(etape)];
    if (!target) {
      throw new KairoError(
        "entree_invalide",
        `Étape inconnue « ${etape} ». Étapes possibles : ${WRITABLE_STATUSES.map(stepLabel).join(", ")}.`,
      );
    }
    const app = await candidatureById(ctx.db, candidature_id);
    if (!app) throw new KairoError("introuvable", "Candidature introuvable pour ce compte.");
    const offre = app.opportunity ? { id: app.opportunity.id, titre: app.opportunity.title, entreprise: app.opportunity.company } : null;
    const before = stepLabel(app.status);
    if (app.status === target) {
      return {
        statut: "deja_a_cette_etape" as const,
        candidature: { id: app.id, etape: before, offre },
        etape_precedente: before,
        message: `Déjà à l'étape ${before}.`,
      };
    }
    await assertWriteAccess(ctx.db);

    const decision = await confirmer(ctx, `Passer « ${offerLabel(app.opportunity)} » de ${before} à ${stepLabel(target)} ?`);
    if (decision === "refuse") {
      return {
        statut: "refusee" as const,
        candidature: { id: app.id, etape: before, offre },
        etape_precedente: before,
        message: "Rien n'a changé.",
      };
    }

    // Garde `updated_at` : si la candidature a bougé depuis la lecture, `conflit` et rien d'écrit.
    const saved = await updateStatus(ctx.db, app, target, ctx.clock.today());
    await addActivity(ctx.db, {
      id: stableUuid(ctx.user.userId, "changer_etape", app.id, target, saved.updated_at),
      applicationId: app.id,
      type: "status_change",
      content: `Passé en ${stepLabel(target)}.`,
    });
    ctx.log.info("écriture", { action: "changer_etape", from: app.status, to: target });
    return {
      statut: "deplacee" as const,
      candidature: { id: app.id, etape: stepLabel(target), offre },
      etape_precedente: before,
      message: `Passée de ${before} à ${stepLabel(target)}.`,
    };
  },

  render(out) {
    const o = out.candidature.offre;
    return o ? `${out.message} — ${o.entreprise} — ${o.titre}` : out.message;
  },
});
