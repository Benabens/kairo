import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { type AnnulationRef, annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, stableUuid, writeError } from "../../kairo/ecritures.js";
import { trainingDay } from "../../kairo/entrainement.js";
import { PAS_ENCORE } from "../../kairo/lecture.js";
import { inline } from "../../kairo/tiers.js";
import { cleanSkills, VEILLE_COLUMNS } from "../../kairo/veille.js";
import { confirmer } from "./_ecriture.js";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Une adresse de post sans suivi (`?utm…`, `#…`), pour ne pas garder deux fois le même post. */
function cleanUrl(raw: string): string {
  const u = new URL(raw);
  u.hash = "";
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|rcm|trk|trackingId|lipi)/i.test(k)) u.searchParams.delete(k);
  return u.toString();
}

export default defineTool({
  name: "ajouter_veille",
  title: "Ajouter une fiche de veille",
  description:
    "Garde un post (LinkedIn le plus souvent) en fiche de veille dans Leviers › Veille compétences : un résumé court dans tes " +
    "mots (≤ 600 caractères), les compétences et outils QUE LE POST CITE (jamais déduits ni ajoutés), son auteur, son adresse et " +
    "sa date quand on les connaît. Un post déjà gardé (même adresse) n'est pas ajouté deux fois. Demande la confirmation avant " +
    "d'écrire ; annulable 7 jours par `annuler`.",
  input: z.object({
    resume: z.string().trim().min(10).max(600).describe("Ce que dit le post, en une à trois phrases."),
    competences: z
      .array(z.string().trim().min(1).max(60))
      .min(1)
      .max(40)
      .describe("Compétences et outils cités par le post, tels qu'il les nomme (« Python », « RAG », « Kubernetes »)."),
    auteur: z.string().trim().min(1).max(200).optional(),
    lien: z.string().trim().url().max(2000).optional().describe("Adresse du post (https)."),
    date_post: z.string().trim().regex(DAY, "AAAA-MM-JJ").optional().describe("Jour du post, s'il est connu (AAAA-MM-JJ)."),
  }),
  output: z.object({
    statut: z.enum(["ajoutee", "deja_la", "refusee"]).describe("deja_la = ce post est déjà gardé : rien d'écrit ; refusee = rien d'écrit."),
    fiche: z.object({ id: z.string().nullable(), resume: z.string(), competences: z.array(z.string()) }),
    annulation: annulationRef,
    message: z.string(),
  }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const skills = cleanSkills(input.competences);
    if (skills.length === 0) throw new KairoError("entree_invalide", "Indique au moins une compétence citée par le post.");
    let url: string | null = null;
    if (input.lien) {
      if (!/^https:\/\//i.test(input.lien)) throw new KairoError("entree_invalide", "L'adresse du post doit commencer par https://.");
      url = cleanUrl(input.lien);
    }
    const resume = input.resume.replace(/\s+/g, " ").trim();
    const out = {
      fiche: { id: null as string | null, resume: inline(resume, 600), competences: skills },
      annulation: null as AnnulationRef,
    };
    if (url) {
      const { data, error } = await ctx.db.from("skill_post").select("id").eq("source_url", url).limit(1);
      if (error) {
        if (error.code === "PGRST205" || error.code === "42P01") throw new KairoError("indisponible", PAS_ENCORE("La veille compétences"));
        throw writeError(error);
      }
      const found = (data ?? []) as { id: string }[];
      if (found.length) {
        return {
          ...out,
          fiche: { ...out.fiche, id: found[0].id },
          statut: "deja_la" as const,
          message: "Ce post est déjà dans ta veille : rien n'a été ajouté.",
        };
      }
    }
    await assertWriteAccess(ctx.db);
    const apercu = [{ objet: "Veille compétences", avant: null, apres: `+ « ${inline(resume, 120)} » [${skills.join(", ")}]` }];
    if (
      (await confirmer(ctx, `Garder ce post dans ta veille (${skills.length} compétence${skills.length > 1 ? "s" : ""}) ?`, apercu)) ===
      "refuse"
    ) {
      return { ...out, statut: "refusee" as const, message: "Tu n'as pas confirmé : rien n'a été ajouté." };
    }
    const id = stableUuid(ctx.user.userId, "ajouter_veille", url ?? resume);
    const row = {
      id,
      summary: resume,
      skills,
      author: input.auteur ?? null,
      source_url: url,
      posted_on: input.date_post ?? null,
      // Le jour de Lausanne, pas celui (UTC) de la base.
      saved_on: trainingDay(ctx.clock.now()),
      origin: "mcp",
    };
    const ins = await ctx.db.from("skill_post").insert(row).select(VEILLE_COLUMNS).single();
    if (ins.error) {
      if (ins.error.code === "23505") {
        return {
          ...out,
          fiche: { ...out.fiche, id },
          statut: "deja_la" as const,
          message: "Ce post est déjà dans ta veille : rien n'a été ajouté.",
        };
      }
      if (/skill_post_cap/.test(ins.error.message ?? ""))
        throw new KairoError("quota_depasse", "2 000 fiches de veille au plus par compte.");
      throw writeError(ins.error);
    }
    const depuis = (ins.data as { updated_at?: string } | null)?.updated_at;
    const journal = new Journal();
    journal
      .unite(`Fiche de veille « ${inline(resume, 100)} »`, "gardée", "retirée")
      .ajout("skill_post", id, depuis ? { depuis } : { ecrit: row });
    const annulation = await enregistrer(ctx, "ajouter_veille", journal);
    ctx.log.info("écriture", { action: "ajouter_veille", competences: skills.length });
    return {
      ...out,
      fiche: { ...out.fiche, id },
      annulation,
      statut: "ajoutee" as const,
      message: `Fiche gardée dans ta veille : ${skills.join(", ")}.`,
    };
  },

  render(out) {
    return `${out.message}${annulationTexte(out.annulation)}`;
  },
});
