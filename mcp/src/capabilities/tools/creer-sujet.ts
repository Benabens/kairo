import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, stableUuid, writeError } from "../../kairo/ecritures.js";
import { KIND_ARG, KIND_LABEL, missingSchema, readSubjectCourses, resolveSubject, SUBJECTS_UNAVAILABLE } from "../../kairo/sujets.js";
import { inline } from "../../kairo/tiers.js";
import { confirmer } from "./_ecriture.js";

type Saved = { id: string; updated_at?: string } | null;
const SORTE = { competence: "compétence", projet: "projet" } as const;

export default defineTool({
  name: "creer_sujet",
  title: "Créer une compétence ou un projet (Mes compétences)",
  description:
    "Crée un sujet dans « Mes compétences » : une compétence (« RAG », « Market making ») ou un projet dont la personne parle " +
    "en entretien (« Kairo », « Biosynex »), avec un cours vide à écrire. Déjà là : rien d'écrit (ou sa sorte change si tu en " +
    "donnes une autre). Pour le relier à des questions : `relier_sujet` ; pour écrire son cours : `ecrire_cours` ou " +
    "`ajouter_au_cours`. Demande la confirmation avant d'écrire.",
  input: z.object({
    nom: z.string().trim().min(1).max(120).describe("Le nom du sujet, tel que la personne le dit."),
    sorte: z.enum(["competence", "projet"]).optional().describe("competence (défaut) ou projet."),
  }),
  output: z.object({
    statut: z.enum(["cree", "modifie", "deja_la", "refusee"]),
    sujet: z.object({ cle: z.string(), titre: z.string(), sorte: z.enum(["competence", "projet"]) }),
    annulation: annulationRef,
    message: z.string(),
  }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const courses = await readSubjectCourses(ctx.db);
    const subject = resolveSubject(input.nom, courses);
    if (!subject) throw new KairoError("entree_invalide", "Un sujet se nomme avec des lettres ou des chiffres.");
    const wanted = input.sorte ? KIND_ARG[input.sorte] : (subject.course?.kind ?? "skill");
    const sujet = { cle: subject.key, titre: subject.label, sorte: KIND_LABEL[wanted] };
    if (subject.course && subject.course.kind === wanted) {
      return {
        statut: "deja_la" as const,
        sujet,
        annulation: null,
        message: `${subject.label} est déjà dans Mes compétences : rien d'écrit.`,
      };
    }
    const question = subject.course
      ? `Ranger « ${inline(subject.label, 80)} » comme ${SORTE[KIND_LABEL[wanted]]} ?`
      : `Créer « ${inline(subject.label, 80)} » (${SORTE[KIND_LABEL[wanted]]}) dans Mes compétences ?`;
    const apercu = [
      {
        objet: "Mes compétences",
        avant: subject.course ? SORTE[KIND_LABEL[subject.course.kind]] : null,
        apres: `${inline(subject.label, 80)} (${SORTE[KIND_LABEL[wanted]]})`,
      },
    ];
    if ((await confirmer(ctx, question, apercu)) === "refuse") {
      return { statut: "refusee" as const, sujet, annulation: null, message: "Tu n'as pas confirmé : rien n'a été écrit." };
    }
    await assertWriteAccess(ctx.db);
    const fail = (error: { code?: string; message: string }) => {
      if (missingSchema(error))
        return new KairoError("indisponible", "Les projets ne sont pas encore ouverts sur ton compte Kairo. Réessaie plus tard.");
      if (/subject_course_cap/.test(error.message ?? "")) return new KairoError("quota_depasse", "500 sujets au plus par compte.");
      return writeError(error);
    };
    const journal = new Journal();
    if (subject.course) {
      const up = await ctx.db.from("subject_course").update({ kind: wanted }).eq("id", subject.course.id).select("id,updated_at").single();
      if (up.error) throw fail(up.error);
      journal
        .unite(`« ${inline(subject.label, 80)} »`, `rangé comme ${SORTE[KIND_LABEL[wanted]]}`, "remis comme avant")
        .modification("subject_course", subject.course.id, { kind: subject.course.kind }, { kind: wanted }, (up.data as Saved)?.updated_at);
    } else {
      const id = stableUuid(ctx.user.userId, "creer_sujet", subject.key);
      const ins = await ctx.db
        .from("subject_course")
        .insert({ id, subject: subject.key, label: subject.label, body: "", origin: "mcp", kind: wanted })
        .select("id,updated_at")
        .single();
      if (ins.error) throw fail(ins.error);
      journal
        .unite(`« ${inline(subject.label, 80)} »`, "créé", "retiré")
        .ajout("subject_course", id, { depuis: (ins.data as Saved)?.updated_at });
    }
    const annulation = await enregistrer(ctx, "creer_sujet", journal);
    ctx.log.info("écriture", { action: "creer_sujet" });
    return {
      statut: subject.course ? ("modifie" as const) : ("cree" as const),
      sujet,
      annulation,
      message: subject.course
        ? `${subject.label} est maintenant rangé comme ${SORTE[KIND_LABEL[wanted]]}.`
        : `${subject.label} est dans Mes compétences (${SORTE[KIND_LABEL[wanted]]}), cours à écrire.`,
    };
  },

  render(out) {
    return `${out.message}${annulationTexte(out.annulation)}`;
  },
});
