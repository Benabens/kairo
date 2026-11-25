import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { type AnnulationRef, annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { COURSE_LABEL_MAX, COURSE_MAX, COURSES_UNAVAILABLE, readCourse, subjectFromName } from "../../kairo/cours.js";
import { assertWriteAccess, stableUuid, writeError } from "../../kairo/ecritures.js";
import { inline } from "../../kairo/tiers.js";

type Saved = { id: string; updated_at?: string } | null;

export default defineTool({
  name: "ecrire_cours",
  title: "Écrire ou compléter mon cours",
  description:
    "Écrit le cours de la personne sur un sujet (« RAG », « Probabilités », « Fit & motivation ») : un cours par sujet, en " +
    "Markdown, celui que « Mon cours » ouvre à côté de chaque question du sujet et contre lequel `prochaine_question` fait " +
    "juger ses réponses. `ajouter` (défaut) complète la fin du cours ; `remplacer` le réécrit entièrement. Écris avec SES mots " +
    "(ce qu'elle vient de dire, de comprendre ou de rater en séance), jamais un cours à ta façon. Écrit sans demander de " +
    "confirmation : c'est la séance que la personne a lancée, et l'écriture s'annule 7 jours par `annuler`.",
  input: z.object({
    sujet: z.string().trim().min(1).max(40).describe("Le sujet tel que la personne le nomme (`contexte.cours.titre` de la question)."),
    texte: z.string().trim().min(1).max(COURSE_MAX).describe("Le texte à écrire, en Markdown (titres ##, listes, **gras**, `code`)."),
    mode: z.enum(["ajouter", "remplacer"]).optional().describe("ajouter (défaut) : à la fin du cours ; remplacer : tout le cours."),
    titre: z.string().trim().min(1).max(COURSE_LABEL_MAX).optional().describe("Le titre du sujet, s'il faut le renommer."),
  }),
  output: z.object({
    statut: z.enum(["cree", "complete", "remplace", "deja_la"]).describe("deja_la = le cours dit déjà exactement cela : rien d'écrit."),
    sujet: z.object({ cle: z.string(), titre: z.string() }),
    longueur: z.number().int().describe("Caractères du cours après l'écriture."),
    repris_du_vault: z
      .boolean()
      .describe("Le cours venait de ses notes (Obsidian) : l'ajout n'y retourne pas ; dis-lui de le reporter dans sa note."),
    annulation: annulationRef,
    message: z.string(),
  }),
  // `remplacer` réécrit tout le cours : destructif, même annulable (règle des annuaires, docs/annuaire-chatgpt.md § 7).
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  solo:
    "compléter son cours est le geste même de la séance que la personne a lancée ; l'écriture ne touche que ses cours et " +
    "s'annule 7 jours par `annuler`.",

  async run(ctx, input) {
    const subject = subjectFromName(input.sujet);
    if (!subject) throw new KairoError("entree_invalide", "Un sujet se nomme avec des lettres ou des chiffres (40 caractères au plus).");
    const mode = input.mode ?? "ajouter";
    const text = input.texte.replace(/\r\n?/g, "\n").trim();
    const before = await readCourse(ctx.db, subject.key);
    const label = input.titre ?? before?.label ?? subject.label;
    const body = mode === "ajouter" && before?.body.trim() ? `${before.body.trimEnd()}\n\n${text}` : text;
    if (body.length > COURSE_MAX) {
      throw new KairoError(
        "entree_invalide",
        "Le cours dépasserait 100 000 caractères : remplace-le par une version resserrée, ou découpe le sujet.",
      );
    }
    const out = { sujet: { cle: subject.key, titre: label }, longueur: body.length, repris_du_vault: before?.origin === "vault" };
    if (before && before.body === body && before.label === label) {
      return {
        ...out,
        statut: "deja_la" as const,
        annulation: null as AnnulationRef,
        message: `Ton cours sur ${label} dit déjà cela : rien d'écrit.`,
      };
    }

    await assertWriteAccess(ctx.db);
    const journal = new Journal();
    const fail = (error: { code?: string; message: string }) => {
      if (error.code === "PGRST205" || error.code === "42P01") return new KairoError("indisponible", COURSES_UNAVAILABLE);
      if (/subject_course_cap/.test(error.message ?? "")) return new KairoError("quota_depasse", "500 cours au plus par compte.");
      if (error.code === "23505") return new KairoError("conflit", "Ce cours vient d'être créé ailleurs : réessaie.");
      return writeError(error);
    };
    if (before) {
      const apres = { body, label, origin: "mcp" };
      const avant = { body: before.body, label: before.label, origin: before.origin };
      const up = await ctx.db.from("subject_course").update(apres).eq("id", before.id).select("id,updated_at").single();
      if (up.error) throw fail(up.error);
      journal
        .unite(`Cours « ${inline(label, 80)} »`, mode === "ajouter" ? "complété" : "réécrit", "remis comme avant")
        .modification("subject_course", before.id, avant, apres, (up.data as Saved)?.updated_at);
    } else {
      const id = stableUuid(ctx.user.userId, "ecrire_cours", subject.key);
      const row = { id, subject: subject.key, label, body, origin: "mcp" };
      const ins = await ctx.db.from("subject_course").insert(row).select("id,updated_at").single();
      if (ins.error) throw fail(ins.error);
      const depuis = (ins.data as Saved)?.updated_at;
      journal.unite(`Cours « ${inline(label, 80)} »`, "créé", "retiré").ajout("subject_course", id, depuis ? { depuis } : { ecrit: row });
    }
    const annulation = await enregistrer(ctx, "ecrire_cours", journal);
    ctx.log.info("écriture", { action: "ecrire_cours", mode });
    const statut = !before ? ("cree" as const) : mode === "ajouter" ? ("complete" as const) : ("remplace" as const);
    const what = { cree: "créé", complete: "complété", remplace: "réécrit" }[statut];
    const vault = out.repris_du_vault ? " Il venait de tes notes : reporte l'ajout dans ta note, Kairo ne l'y écrit pas." : "";
    return { ...out, statut, annulation, message: `Ton cours sur ${label} est ${what} (${body.length} caractères).${vault}` };
  },

  render(out) {
    return `${out.message}${annulationTexte(out.annulation)}`;
  },
});
