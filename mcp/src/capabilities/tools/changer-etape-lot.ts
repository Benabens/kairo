import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { asKairoError, KairoError } from "../../core/errors.js";
import { ANNULATION_MAX_UNITES, annulationRef, annulationTexte, carteTouchee, enregistrer, Journal } from "../../kairo/annulation.js";
import {
  addActivity,
  assertWriteAccess,
  type CandidatureRow,
  candidatureById,
  candidatureForOffer,
  createCandidature,
  offerBrief,
  stableUuid,
  statusBefore,
  updateStatus,
  writeError,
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
const DEMANDE = z
  .object({
    candidature_id: uuidArg("candidature_id").optional(),
    offre_id: uuidArg("offre_id").optional(),
    etape: z.string().trim().min(1).describe(ETAPE_DESCRIPTION),
    date: z.iso.date().optional(),
  })
  .refine((v) => Boolean(v.candidature_id) !== Boolean(v.offre_id), "Indique candidature_id OU offre_id.");
type LotTarget = ReturnType<typeof etapeCible> | "retirer";
const lotTarget = (value: string): LotTarget => (/^(retirer|supprimer)$/i.test(value.trim()) ? "retirer" : etapeCible(value));
const targetLabel = (value: LotTarget) => (value === "retirer" ? "Retirée du Pipeline" : stepLabel(value));

export default defineTool({
  name: "changer_etape_lot",
  title: "Changer l'étape de plusieurs candidatures",
  description:
    `Applique jusqu'à ${ANNULATION_MAX_UNITES} changements datés, chacun par candidature_id OU offre_id (carte créée si besoin), ` +
    "en une seule confirmation de la personne : l'aperçu les liste toutes, le résultat dit ce qui s'est passé ligne par " +
    "ligne, et un seul jeton `annuler` défait tout le lot. Comme `changer_etape` pour chacune. N'envoie rien à l'employeur.",
  input: z
    .object({
      lignes: z
        .array(DEMANDE)
        .min(1)
        .max(ANNULATION_MAX_UNITES)
        .optional()
        .describe(`Identifiants des candidatures (rendus par \`suivi\`), ${ANNULATION_MAX_UNITES} au plus.`),
      candidature_ids: z
        .array(uuidArg("candidature_id"))
        .min(1)
        .max(ANNULATION_MAX_UNITES)
        .optional()
        .describe("Compatibilité : lot vers une même étape."),
      offre_ids: z
        .array(uuidArg("offre_id"))
        .min(1)
        .max(ANNULATION_MAX_UNITES)
        .optional()
        .describe("Offres à déplacer vers une même étape ; une carte est créée si elle manque."),
      etape: z.string().trim().min(1).optional().describe(ETAPE_DESCRIPTION),
      date: z.iso.date().optional().describe("Date commune au lot ; défaut : aujourd’hui."),
    })
    .refine(
      (v) => Boolean(v.lignes) || Boolean((v.candidature_ids || v.offre_ids) && v.etape),
      "Indique lignes, ou des identifiants + etape.",
    ),
  output: z.object({
    statut: z.enum(["fait", "partiel", "rien_a_faire", "refusee"]).describe("refusee = la personne n'a pas confirmé : rien n'a été écrit."),
    etape: z.string(),
    lignes: z.array(LIGNE),
    message: z.string(),
    annulation: annulationRef,
  }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const source: z.infer<typeof DEMANDE>[] = input.lignes ?? [
      ...(input.candidature_ids ?? []).map((candidature_id) => ({ candidature_id, etape: input.etape as string, date: input.date })),
      ...(input.offre_ids ?? []).map((offre_id) => ({ offre_id, etape: input.etape as string, date: input.date })),
    ];
    const demandes = source.map((d) => ({
      ...d,
      target: lotTarget(d.etape),
      date: d.date ?? ctx.clock.today(),
      dateExplicite: Boolean(d.date),
    }));
    const lus: {
      id: string;
      app: CandidatureRow | null;
      offreId?: string;
      offreLabel?: string;
      target: LotTarget;
      date: string;
      dateExplicite: boolean;
    }[] = [];
    for (const d of demandes) {
      const app = d.candidature_id
        ? await candidatureById(ctx.db, d.candidature_id)
        : await candidatureForOffer(ctx.db, d.offre_id as string);
      const offre = !app && d.offre_id ? await offerBrief(ctx.db, d.offre_id) : null;
      if (!app && d.offre_id && !offre) throw new KairoError("introuvable", `Offre introuvable : ${d.offre_id}.`);
      lus.push({
        id: app?.id ?? d.candidature_id ?? (d.offre_id as string),
        app,
        offreId: d.offre_id,
        // Ce que la personne lit dans l'aperçu : « Entreprise — Intitulé », jamais un identifiant (phase 9).
        ...(offre && { offreLabel: offerLabel(offre) }),
        target: d.target,
        date: d.date,
        dateExplicite: d.dateExplicite,
      });
    }

    type Ligne = z.infer<typeof LIGNE>;
    const ligne = (id: string, app: CandidatureRow | null, statut: Ligne["statut"], message: string): Ligne => ({
      candidature_id: id,
      offre: app ? offerLabel(app.opportunity) : null,
      statut,
      etape_precedente: app ? stepLabel(app.status) : null,
      message,
    });
    const aDeplacer = lus.filter(
      (l) =>
        (l.app === null && Boolean(l.offreId) && l.target !== "retirer") ||
        (l.app !== null &&
          (l.target === "retirer" ||
            l.app.status !== l.target ||
            (l.dateExplicite && l.target === "applied" && l.app.applied_at !== l.date))),
    );
    const fixes = lus
      .filter((l) => !aDeplacer.includes(l))
      .map((l) =>
        l.app
          ? ligne(l.id, l.app, "deja_a_cette_etape", `Déjà à l'étape ${targetLabel(l.target)}.`)
          : ligne(l.id, null, "introuvable", "Candidature introuvable pour ce compte."),
      );
    if (aDeplacer.length === 0) {
      return { statut: "rien_a_faire" as const, etape: "plusieurs", lignes: fixes, message: "Rien à déplacer.", annulation: null };
    }
    await assertWriteAccess(ctx.db);

    const n = aDeplacer.length;
    const apercu = aDeplacer.map(({ app, offreLabel, target, date }) => ({
      objet: app ? offerLabel(app.opportunity) : (offreLabel ?? "(offre)"),
      avant: app ? stepLabel(app.status) : "Hors Pipeline",
      apres: `${targetLabel(target)}${target === "retirer" ? "" : ` · ${date}`}`,
    }));
    const decision = await confirmer(
      ctx,
      `Appliquer ${n} changement${n > 1 ? "s" : ""} ?\n${apercu.map((c) => `- ${c.objet} (${c.avant} → ${c.apres})`).join("\n")}`,
      apercu,
    );
    if (decision === "refuse") {
      return {
        statut: "refusee" as const,
        etape: "plusieurs",
        lignes: [...aDeplacer.map(({ id, app }) => ligne(id, app, "refusee", "Rien n'a changé.")), ...fixes],
        message: "Rien n'a changé.",
        annulation: null,
      };
    }

    const journal = new Journal();
    const faites: Ligne[] = [];
    let stop: string | null = null;
    for (const demande of aDeplacer) {
      const { id, offreId, target, date } = demande;
      let app = demande.app;
      let created = false;
      if (stop) {
        faites.push(ligne(id, app, "erreur", stop));
        continue;
      }
      try {
        if (target === "retirer") {
          if (!app) throw new KairoError("introuvable", "Candidature introuvable.");
          const raison = await carteTouchee(ctx.db, app.id);
          if (raison) throw new KairoError("conflit", raison);
          const full = await ctx.db.from("application").select("*").eq("id", app.id).maybeSingle();
          if (full.error) throw full.error;
          const acts = await ctx.db.from("activity").select("id,application_id,type,content,created_at").eq("application_id", app.id);
          if (acts.error) throw acts.error;
          const del = await ctx.db.from("application").delete().eq("id", app.id).eq("updated_at", app.updated_at).select("id");
          if (del.error) throw writeError(del.error);
          if (((del.data ?? []) as unknown[]).length === 0)
            throw new KairoError("conflit", "Cette candidature vient d'être modifiée ailleurs.");
          const unite = journal.unite(offerLabel(app.opportunity), "Retirée du Pipeline", stepLabel(app.status));
          for (const a of (acts.data ?? []) as Record<string, unknown>[]) unite.retrait("activity", a);
          unite.retrait("application", full.data as Record<string, unknown>);
          faites.push(ligne(id, app, "deplacee", "Retirée du Pipeline."));
          continue;
        }
        if (!app && offreId) {
          const made = await createCandidature(ctx.db, {
            id: stableUuid(ctx.user.userId, "changer_etape_lot", offreId),
            opportunityId: offreId,
            status: "saved",
          });
          app = await candidatureForOffer(ctx.db, offreId);
          if (!app) throw new Error("Candidature créée illisible");
          created = made.created;
        }
        if (!app) throw new Error("Candidature introuvable");
        const label = offerLabel(app.opportunity);
        const before = stepLabel(app.status);
        const saved = await updateStatus(ctx.db, app, target, date);
        const cible = stepLabel(target);
        const unite = journal.unite(label, cible, created ? "Hors Pipeline" : before);
        if (created) unite.ajout("application", app.id, { intacte: true });
        unite.modification("application", app.id, statusBefore(app, saved.patch), saved.patch, saved.updated_at);
        const content = `Passé en ${cible}.`;
        const activityId = stableUuid(ctx.user.userId, "changer_etape", app.id, target, saved.updated_at);
        if (await addActivity(ctx.db, { id: activityId, applicationId: app.id, type: "status_change", content })) {
          unite.ajout("activity", activityId, { ecrit: { type: "status_change", content } });
        }
        faites.push(ligne(app.id, app, "deplacee", `Passée de ${before} à ${cible}.`));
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
    ctx.log.info("écriture", { action: "changer_etape_lot", demandees: demandes.length, deplacees: ok });
    const done = ok === aDeplacer.length;
    return {
      statut: ok === 0 ? ("rien_a_faire" as const) : done ? ("fait" as const) : ("partiel" as const),
      etape: "plusieurs",
      lignes: [...faites, ...fixes],
      message: `${ok} candidature${ok > 1 ? "s" : ""} mise${ok > 1 ? "s" : ""} à jour${ok < aDeplacer.length ? ` (${aDeplacer.length - ok} non déplacée${aDeplacer.length - ok > 1 ? "s" : ""}, voir lignes)` : ""}.`,
      annulation,
    };
  },

  render(out) {
    const rows = out.lignes.map((l) => `- ${l.offre ?? "(introuvable)"} : ${l.message} · candidature ${l.candidature_id}`);
    return [`${out.message}${annulationTexte(out.annulation)}`, ...rows].join("\n");
  },
});
