import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { asKairoError } from "../../core/errors.js";
import { ANNULATION_MAX_UNITES, annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import {
  addActivity,
  assertWriteAccess,
  type CandidatureRow,
  candidatureById,
  stableUuid,
  statusBefore,
  updateStatus,
} from "../../kairo/ecritures.js";
import { confirmer, offerLabel, stepLabel, uuidArg } from "./_ecriture.js";
import { ETAPE_DESCRIPTION, etapeCible } from "./_etapes.js";

const LIGNE = z.object({
  candidature_id: z.string(),
  offre: z.string().nullable().describe("« Entreprise — Intitulé » (null si la candidature est introuvable)."),
  statut: z
    .enum(["deplacee", "deja_a_cette_etape", "introuvable", "conflit", "erreur", "a_deplacer", "refusee"])
    .describe("Ligne par ligne. a_deplacer = aperçu ; conflit = modifiée ailleurs entre-temps, rien écrit pour elle."),
  etape_precedente: z.string().nullable(),
  message: z.string(),
});

export default defineTool({
  name: "changer_etape_lot",
  title: "Changer l'étape de plusieurs candidatures",
  description:
    `Déplace jusqu'à ${ANNULATION_MAX_UNITES} candidatures du Pipeline vers UNE même étape (Candidaté, Refusé, Sans nouvelles…), ` +
    "en une seule confirmation de la personne : l'aperçu les liste toutes, le résultat dit ce qui s'est passé ligne par " +
    "ligne, et un seul jeton `annuler` défait tout le lot. Comme `changer_etape` pour chacune. N'envoie rien à l'employeur.",
  input: z.object({
    candidature_ids: z
      .array(uuidArg("candidature_id"))
      .min(1)
      .max(ANNULATION_MAX_UNITES)
      .describe(`Identifiants des candidatures (rendus par \`suivi\`), ${ANNULATION_MAX_UNITES} au plus.`),
    etape: z.string().trim().min(1).describe(ETAPE_DESCRIPTION),
  }),
  output: z.object({
    statut: z.enum(["fait", "partiel", "rien_a_faire", "refusee"]).describe("refusee = la personne n'a pas confirmé : rien n'a été écrit."),
    etape: z.string(),
    lignes: z.array(LIGNE),
    message: z.string(),
    annulation: annulationRef,
  }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, { candidature_ids, etape }) {
    const target = etapeCible(etape);
    const cible = stepLabel(target);
    const ids = [...new Set(candidature_ids.map((id) => id.toLowerCase()))];
    const lus: { id: string; app: CandidatureRow | null }[] = [];
    for (const id of ids) lus.push({ id, app: await candidatureById(ctx.db, id) });

    type Ligne = z.infer<typeof LIGNE>;
    const ligne = (id: string, app: CandidatureRow | null, statut: Ligne["statut"], message: string): Ligne => ({
      candidature_id: id,
      offre: app ? offerLabel(app.opportunity) : null,
      statut,
      etape_precedente: app ? stepLabel(app.status) : null,
      message,
    });
    const aDeplacer = lus.filter((l): l is { id: string; app: CandidatureRow } => l.app !== null && l.app.status !== target);
    const fixes = lus
      .filter((l) => !aDeplacer.includes(l as { id: string; app: CandidatureRow }))
      .map((l) =>
        l.app
          ? ligne(l.id, l.app, "deja_a_cette_etape", `Déjà à l'étape ${cible}.`)
          : ligne(l.id, null, "introuvable", "Candidature introuvable pour ce compte."),
      );
    if (aDeplacer.length === 0) {
      return { statut: "rien_a_faire" as const, etape: cible, lignes: fixes, message: "Rien à déplacer.", annulation: null };
    }
    await assertWriteAccess(ctx.db);

    const n = aDeplacer.length;
    const apercu = aDeplacer.map(({ app }) => ({ objet: offerLabel(app.opportunity), avant: stepLabel(app.status), apres: cible }));
    const decision = await confirmer(
      ctx,
      `Passer ${n} candidature${n > 1 ? "s" : ""} en ${cible} ?\n${apercu.map((c) => `- ${c.objet} (${c.avant})`).join("\n")}`,
      apercu,
    );
    if (decision === "refuse") {
      return {
        statut: "refusee" as const,
        etape: cible,
        lignes: [...aDeplacer.map(({ id, app }) => ligne(id, app, "refusee", "Rien n'a changé.")), ...fixes],
        message: "Rien n'a changé.",
        annulation: null,
      };
    }

    const journal = new Journal();
    const faites: Ligne[] = [];
    let stop: string | null = null;
    for (const { id, app } of aDeplacer) {
      if (stop) {
        faites.push(ligne(id, app, "erreur", stop));
        continue;
      }
      const label = offerLabel(app.opportunity);
      const before = stepLabel(app.status);
      try {
        const saved = await updateStatus(ctx.db, app, target, ctx.clock.today());
        const unite = journal
          .unite(label, cible, before)
          .modification("application", app.id, statusBefore(app, saved.patch), saved.patch, saved.updated_at);
        const content = `Passé en ${cible}.`;
        const activityId = stableUuid(ctx.user.userId, "changer_etape", app.id, target, saved.updated_at);
        if (await addActivity(ctx.db, { id: activityId, applicationId: app.id, type: "status_change", content })) {
          unite.ajout("activity", activityId, { ecrit: { type: "status_change", content } });
        }
        faites.push(ligne(id, app, "deplacee", `Passée de ${before} à ${cible}.`));
      } catch (err) {
        const k = asKairoError(err);
        // Paywall coupé en cours de lot : on s'arrête, ce qui est fait reste annulable.
        if (k.code === "abonnement_requis") {
          stop = k.message;
          faites.push(ligne(id, app, "erreur", k.message));
          continue;
        }
        faites.push(ligne(id, app, k.code === "conflit" ? "conflit" : "erreur", k.message));
      }
    }
    const annulation = await enregistrer(ctx, "changer_etape_lot", journal);
    const ok = faites.filter((l) => l.statut === "deplacee").length;
    ctx.log.info("écriture", { action: "changer_etape_lot", to: target, demandees: ids.length, deplacees: ok });
    const done = ok === aDeplacer.length;
    return {
      statut: ok === 0 ? ("rien_a_faire" as const) : done ? ("fait" as const) : ("partiel" as const),
      etape: cible,
      lignes: [...faites, ...fixes],
      message: `${ok} candidature${ok > 1 ? "s" : ""} passée${ok > 1 ? "s" : ""} en ${cible}${ok < aDeplacer.length ? ` (${aDeplacer.length - ok} non déplacée${aDeplacer.length - ok > 1 ? "s" : ""}, voir lignes)` : ""}.`,
      annulation,
    };
  },

  render(out) {
    const rows = out.lignes.map((l) => `- ${l.offre ?? "(introuvable)"} : ${l.message} · candidature ${l.candidature_id}`);
    return [`${out.message}${annulationTexte(out.annulation)}`, ...rows].join("\n");
  },
});
