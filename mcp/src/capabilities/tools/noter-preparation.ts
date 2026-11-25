import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { type AnnulationRef, annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, stableUuid, writeError } from "../../kairo/ecritures.js";
import { trainingDay } from "../../kairo/entrainement.js";
import { PAS_ENCORE } from "../../kairo/lecture.js";
import { FIABILITE, officialHosts, PREP_ENTRY_COLUMNS, resolvePrepCompany, slugKey } from "../../kairo/prep.js";
import { companyKey } from "../../kairo/ressources.js";
import { inline } from "../../kairo/tiers.js";
import { confirmer } from "./_ecriture.js";

const KINDS = ["online_test", "phone_screen", "technical", "behavioral", "case_study", "final_round", "other"] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const host = (url: string) => new URL(url).hostname.replace(/^www\./, "").toLowerCase();

type EntryRow = Record<string, unknown> & { id: string; updated_at?: string };

export default defineTool({
  name: "noter_preparation",
  title: "Ajouter à la préparation d'une entreprise",
  description:
    "Ajoute (ou met à jour) une information de préparation PRIVÉE pour une entreprise et un tour (« Test en ligne », " +
    "« Superday ») : ce que la personne a appris d'un recruteur, d'un candidat, d'une page. Rangée « officiel » SEULEMENT si la " +
    "source est sur un domaine officiel déjà connu de la fiche Kairo de l'entreprise (page carrières…) ; sinon « retours de " +
    "candidats » (non officiel), et l'outil dit pourquoi. Le catalogue public de Kairo n'est jamais modifié. Un même tour de la " +
    "même entreprise est mis à jour, pas doublé. Demande la confirmation ; annulable 7 jours par `annuler`.",
  input: z.object({
    entreprise: z.string().trim().min(1).max(120),
    tour: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .describe("Le tour concerné, tel que la fiche le nomme si elle l'a (outil `preparation_entretien`)."),
    type: z.enum(KINDS).optional().describe("Type du tour (défaut : technical)."),
    resume: z.string().trim().min(10).max(1200).describe("Ce qu'il faut savoir, dans tes mots."),
    source_url: z.string().trim().url().max(2000).optional().describe("Page où l'information se lit (https)."),
    source_libelle: z.string().trim().min(1).max(200).optional().describe("Ce qu'est cette page (« Page carrières », « Fil Reddit »)."),
    citation: z.string().trim().max(400).optional().describe("Les mots de la page qui le disent (≤ 25 mots)."),
    lu_le: z.string().trim().regex(DAY, "AAAA-MM-JJ").optional().describe("Jour où la page a été lue (défaut : aujourd'hui)."),
    position: z.number().int().min(1).max(50).optional().describe("Tour nouveau : sa place parmi ceux de la fiche (1 = le premier)."),
  }),
  output: z.object({
    statut: z.enum(["ajoute", "mis_a_jour", "deja_la", "refusee"]),
    entreprise: z.string(),
    tour: z.string(),
    tour_du_catalogue: z.boolean().describe("true = complète un tour de la fiche ; false = un tour que la fiche n'a pas."),
    fiabilite: z.enum(["officiel", "retours de candidats"]),
    pourquoi: z.string().describe("Pourquoi cette fiabilité."),
    annulation: annulationRef,
    message: z.string(),
  }),
  // Un même tour de la même entreprise est mis à jour (écrasé), pas doublé : destructif.
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    if (input.source_url && !/^https:\/\//i.test(input.source_url)) {
      throw new KairoError("entree_invalide", "La source doit être une adresse https://.");
    }
    if (input.citation && input.citation.split(/\s+/).filter(Boolean).length > 25) {
      throw new KairoError("entree_invalide", "La citation fait plus de 25 mots : garde seulement ceux qui prouvent l'information.");
    }
    const hit = resolvePrepCompany(input.entreprise);
    const sheet = hit?.sheet ?? null;
    const companyKeyValue = hit?.key ?? slugKey(input.entreprise);
    if (!companyKeyValue) throw new KairoError("entree_invalide", "Nom d'entreprise illisible.");
    const known = (sheet?.rounds ?? []).find((r) => r.slug === slugKey(input.tour) || companyKey(r.title) === companyKey(input.tour));
    const roundSlug = known?.slug ?? slugKey(input.tour);
    if (!roundSlug) throw new KairoError("entree_invalide", "Nom de tour illisible.");
    const roundTitle = known?.title ?? inline(input.tour, 120);

    // Fiabilité : officiel seulement sur un domaine officiel connu de la fiche.
    const hosts = officialHosts(sheet);
    const srcHost = input.source_url ? host(input.source_url) : null;
    const official = srcHost !== null && [...hosts].some((h) => srcHost === h || srcHost.endsWith(`.${h}`));
    const reliability = official ? "official" : "candidates";
    const pourquoi = official
      ? `source sur ${srcHost}, domaine officiel de la fiche ${hit?.name ?? ""}`.trim()
      : !input.source_url
        ? "pas de source : rangé en retours de candidats"
        : !sheet
          ? "Kairo n'a pas de fiche pour cette entreprise, donc aucun domaine officiel connu : rangé en retours de candidats"
          : `${srcHost} n'est pas un domaine officiel connu de la fiche (${[...hosts].join(", ") || "aucun"}) : rangé en retours de candidats`;
    const companyName = hit?.name ?? inline(input.entreprise, 120);
    const row = {
      company_key: companyKeyValue,
      company_name: companyName,
      round_slug: roundSlug,
      round_title: roundTitle,
      kind: input.type ?? known?.kind ?? "technical",
      summary: input.resume.replace(/\s+/g, " ").trim(),
      reliability,
      source_url: input.source_url ?? null,
      source_label: input.source_libelle ?? null,
      quote: input.citation ?? null,
      checked_on: input.source_url ? (input.lu_le ?? trainingDay(ctx.clock.now())) : null,
      position: known ? null : (input.position ?? null),
      origin: "mcp",
    };
    const out = {
      entreprise: companyName,
      tour: roundTitle,
      tour_du_catalogue: Boolean(known),
      fiabilite: FIABILITE[reliability],
      pourquoi,
      annulation: null as AnnulationRef,
    };

    const prev = await ctx.db
      .from("prep_entry")
      .select(PREP_ENTRY_COLUMNS)
      .eq("company_key", companyKeyValue)
      .eq("round_slug", roundSlug)
      .maybeSingle();
    if (prev.error) {
      if (prev.error.code === "PGRST205" || prev.error.code === "42P01")
        throw new KairoError("indisponible", PAS_ENCORE("Les ajouts de préparation"));
      throw writeError(prev.error);
    }
    const before = prev.data as EntryRow | null;
    const changed = before
      ? (Object.keys(row) as (keyof typeof row)[]).filter((k) => k !== "origin" && (before[k] ?? null) !== row[k])
      : [];
    if (before && changed.length === 0) {
      return { ...out, statut: "deja_la" as const, message: "Cette information est déjà notée pour ce tour : rien n'a changé." };
    }
    await assertWriteAccess(ctx.db);
    const where = `« ${roundTitle} » chez ${companyName}`;
    const apercu = [
      {
        objet: `Préparation ${where} (privé)`,
        avant: before
          ? `${inline(String(before.summary), 120)} [${FIABILITE[before.reliability === "official" ? "official" : "candidates"]}]`
          : null,
        apres: `${inline(row.summary, 120)} [${FIABILITE[reliability]}]`,
      },
    ];
    const question = `${before ? "Mettre à jour" : "Ajouter"} ta préparation pour ${where}, rangée « ${FIABILITE[reliability]} » (${pourquoi}) ?`;
    if ((await confirmer(ctx, question, apercu)) === "refuse") {
      return { ...out, statut: "refusee" as const, message: "Tu n'as pas confirmé : rien n'a été écrit." };
    }
    const journal = new Journal();
    if (before) {
      const avant = Object.fromEntries(changed.map((k) => [k, before[k] ?? null]));
      const apres = Object.fromEntries(changed.map((k) => [k, row[k]]));
      const up = await ctx.db.from("prep_entry").update(apres).eq("id", before.id).select("id,updated_at").single();
      if (up.error) throw writeError(up.error);
      journal
        .unite(`Préparation ${where}`, "mise à jour", "remise comme avant")
        .modification("prep_entry", before.id, avant, apres, (up.data as EntryRow | null)?.updated_at);
    } else {
      const id = stableUuid(ctx.user.userId, "noter_preparation", companyKeyValue, roundSlug);
      const ins = await ctx.db
        .from("prep_entry")
        .insert({ id, ...row })
        .select("id,updated_at")
        .single();
      if (ins.error) {
        if (/prep_entry_cap/.test(ins.error.message ?? ""))
          throw new KairoError("quota_depasse", "500 ajouts de préparation au plus par compte.");
        throw writeError(ins.error);
      }
      const depuis = (ins.data as EntryRow | null)?.updated_at;
      journal.unite(`Préparation ${where}`, "ajoutée", "retirée").ajout("prep_entry", id, depuis ? { depuis } : { ecrit: row });
    }
    const annulation = await enregistrer(ctx, "noter_preparation", journal);
    ctx.log.info("écriture", { action: "noter_preparation", fiabilite: reliability });
    return {
      ...out,
      annulation,
      statut: before ? ("mis_a_jour" as const) : ("ajoute" as const),
      message: `${before ? "Mis à jour" : "Ajouté"} : ${where}, « ${FIABILITE[reliability]} » (${pourquoi}).`,
    };
  },

  render(out) {
    return `${out.message}${annulationTexte(out.annulation)}`;
  },
});
