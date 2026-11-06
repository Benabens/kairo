import { createHash } from "node:crypto";
import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { addActivity, assertWriteAccess, candidatureById, stableUuid } from "../../kairo/ecritures.js";
import { candidatureRef, confirmer, offerLabel, stepLabel, uuidArg } from "./_ecriture.js";

/** Même plafond qu'une ligne de timeline lisible ; une note plus longue va dans la fiche de l'app. */
const MAX_NOTE = 2000;

export default defineTool({
  name: "noter_candidature",
  title: "Ajouter une note à une candidature",
  description:
    "Ajoute une note datée à la timeline d'une candidature (comme « Ajouter une note » dans la fiche de l'app). " +
    "N'efface ni ne remplace jamais les notes existantes. Demande d'abord la confirmation de la personne. " +
    "N'y mets jamais de donnée sensible (santé, nationalité, numéro de document…) ni de mot de passe. Rend un jeton `annuler`.",
  input: z.object({
    candidature_id: uuidArg("candidature_id").describe("Identifiant de la candidature (rendu par `suivi`)."),
    note: z.string().trim().min(1, "note vide").max(MAX_NOTE).describe(`Texte de la note (${MAX_NOTE} caractères au plus).`),
  }),
  output: z.object({
    statut: z.enum(["ajoutee", "deja_ajoutee", "refusee"]).describe("refusee = la personne n'a pas confirmé : rien n'a été écrit."),
    candidature: candidatureRef,
    message: z.string(),
    annulation: annulationRef,
  }),
  // Ajoute (jamais n'écrase). Deux notes différentes s'ajoutent : pas idempotent au sens strict ;
  // la même note le même jour n'est écrite qu'une fois (clé d'idempotence ci-dessous).
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },

  async run(ctx, { candidature_id, note }) {
    const app = await candidatureById(ctx.db, candidature_id);
    if (!app) throw new KairoError("introuvable", "Candidature introuvable pour ce compte.");
    const ref = {
      id: app.id,
      etape: stepLabel(app.status),
      offre: app.opportunity ? { id: app.opportunity.id, titre: app.opportunity.title, entreprise: app.opportunity.company } : null,
    };
    await assertWriteAccess(ctx.db);

    const label = offerLabel(app.opportunity);
    const decision = await confirmer(ctx, `Ajouter cette note à « ${label} » ?\n\n${note}`, [
      { objet: `${label} — timeline`, avant: null, apres: `note : ${note.length > 200 ? `${note.slice(0, 200)}…` : note}` },
    ]);
    if (decision === "refuse") return { statut: "refusee" as const, candidature: ref, message: "Aucune note ajoutée.", annulation: null };

    // Clé d'idempotence : (compte, candidature, texte, jour). Un `requestState` rejoué retombe dessus.
    const digest = createHash("sha256").update(note).digest("base64url");
    const noteId = stableUuid(ctx.user.userId, "noter_candidature", app.id, digest, ctx.clock.today());
    const added = await addActivity(ctx.db, { id: noteId, applicationId: app.id, type: "note", content: note });
    const journal = new Journal();
    // Annuler = retirer CETTE note (gardée par son empreinte, jamais par son texte), si elle n'a pas été modifiée.
    if (added) journal.unite(`${label} — note`, "ajoutée", "retirée").ajout("activity", noteId, { ecrit: { type: "note", content: note } });
    const annulation = await enregistrer(ctx, "noter_candidature", journal);
    // Jamais le texte de la note au journal.
    ctx.log.info("écriture", { action: "noter_candidature", added });
    return added
      ? { statut: "ajoutee" as const, candidature: ref, message: "Note ajoutée à la timeline.", annulation }
      : { statut: "deja_ajoutee" as const, candidature: ref, message: "Cette note est déjà dans la timeline (aujourd'hui).", annulation };
  },

  render(out) {
    const o = out.candidature.offre;
    return `${o ? `${out.message} — ${o.entreprise} — ${o.titre}` : out.message}${annulationTexte(out.annulation)}`;
  },
});
