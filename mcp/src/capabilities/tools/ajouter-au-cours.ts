import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { type AnnulationRef, annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, stableUuid, writeError } from "../../kairo/ecritures.js";
import { ENTRY_MAX, missingSchema, readSubjectCourses, resolveSubject, SUBJECTS_UNAVAILABLE } from "../../kairo/sujets.js";
import { inline } from "../../kairo/tiers.js";

type Saved = { id: string; updated_at?: string } | null;

export default defineTool({
  name: "ajouter_au_cours",
  title: "Ajouter au cours d'un sujet (ajout daté)",
  description:
    "Ajoute au cours de la personne sur un sujet (« RAG », « Fit & motivation », « Kairo ») un morceau DATÉ : ce qu'elle vient " +
    "de comprendre ou de rater en séance, avec SES mots. L'ajout s'affiche sous son cours dans « Mes compétences », avec sa date, " +
    "et ne réécrit jamais le cours (ni sa note Obsidian). Sujet sans cours : le cours est créé vide. Pour réécrire le cours " +
    "lui-même : `ecrire_cours`. Écrit sans demander de confirmation : c'est la séance que la personne a lancée, et l'ajout " +
    "s'annule 7 jours par `annuler`.",
  input: z.object({
    sujet: z.string().trim().min(1).max(120).describe("Le sujet tel que la personne le nomme (`contexte.cours.titre` de la question)."),
    texte: z.string().trim().min(1).max(ENTRY_MAX).describe("L'ajout, en Markdown, avec ses mots à elle."),
  }),
  output: z.object({
    statut: z.enum(["ajoute", "deja_la"]).describe("deja_la = ce même ajout existe déjà sous ce cours : rien d'écrit."),
    sujet: z.object({ cle: z.string(), titre: z.string() }),
    ajouts: z.number().int().describe("Nombre d'ajouts sous ce cours après l'écriture."),
    annulation: annulationRef,
    message: z.string(),
  }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  solo:
    "un ajout daté au cours est le geste même de la séance que la personne a lancée ; il ne réécrit rien, ne touche que ses " +
    "cours et s'annule 7 jours par `annuler`.",

  async run(ctx, input) {
    const courses = await readSubjectCourses(ctx.db);
    const subject = resolveSubject(input.sujet, courses);
    if (!subject) throw new KairoError("entree_invalide", "Un sujet se nomme avec des lettres ou des chiffres.");
    const text = input.texte.replace(/\r\n?/g, "\n").trim();
    const fail = (error: { code?: string; message: string }) => {
      if (missingSchema(error)) return new KairoError("indisponible", SUBJECTS_UNAVAILABLE);
      if (/_cap\b|row_cap|cap\b/.test(error.message ?? ""))
        return new KairoError("quota_depasse", "Trop d'ajouts sur ce compte : regroupe-les dans le cours.");
      return writeError(error);
    };
    const prev = await ctx.db.from("subject_course_entry").select("id,body").eq("subject", subject.key).limit(1000);
    if (prev.error) throw fail(prev.error);
    const existing = (prev.data ?? []) as { id: string; body: string }[];
    const out = { sujet: { cle: subject.key, titre: subject.label } };
    if (existing.some((e) => e.body.trim() === text)) {
      return {
        ...out,
        statut: "deja_la" as const,
        ajouts: existing.length,
        annulation: null as AnnulationRef,
        message: `Ton cours sur ${subject.label} a déjà cet ajout : rien d'écrit.`,
      };
    }

    await assertWriteAccess(ctx.db);
    // Sujet sans cours : le cours vide d'abord (un ajout est rattaché à un cours). Il reste si
    // l'ajout est annulé : le sujet existe, rien de la personne n'est perdu.
    if (!subject.course) {
      const row = {
        id: stableUuid(ctx.user.userId, "ajouter_au_cours", subject.key),
        subject: subject.key,
        label: subject.label,
        body: "",
        origin: "mcp",
      };
      const ins = await ctx.db.from("subject_course").insert(row).select("id").single();
      if (ins.error && ins.error.code !== "23505") throw fail(ins.error);
    }
    const id = stableUuid(ctx.user.userId, "ajouter_au_cours", subject.key, text);
    const ins = await ctx.db
      .from("subject_course_entry")
      .insert({ id, subject: subject.key, body: text, origin: "mcp" })
      .select("id,updated_at")
      .single();
    if (ins.error) throw fail(ins.error);
    // Le cours « bouge » avec ses ajouts (déclencheur `touch_updated_at`) : annuler sa création ou sa
    // réécriture ne pourra plus emporter cet ajout.
    await ctx.db.from("subject_course").update({ label: subject.label }).eq("subject", subject.key);
    const journal = new Journal();
    journal
      .unite(`Ajout au cours « ${inline(subject.label, 80)} »`, "ajouté", "retiré")
      .ajout("subject_course_entry", id, { depuis: (ins.data as Saved)?.updated_at });
    const annulation = await enregistrer(ctx, "ajouter_au_cours", journal);
    ctx.log.info("écriture", { action: "ajouter_au_cours" });
    return {
      ...out,
      statut: "ajoute" as const,
      ajouts: existing.length + 1,
      annulation,
      message: `Ajouté à ton cours sur ${subject.label}, daté d'aujourd'hui (${existing.length + 1} ajout${existing.length ? "s" : ""}).`,
    };
  },

  render(out) {
    return `${out.message}${annulationTexte(out.annulation)}`;
  },
});
