import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, stableUuid, writeError } from "../../kairo/ecritures.js";
import { missingSchema, readSubjectCourses, readTagsOf, resolveSubject, SUBJECTS_UNAVAILABLE, tagLabelFor } from "../../kairo/sujets.js";
import { inline } from "../../kairo/tiers.js";
import { confirmer, uuidArg } from "./_ecriture.js";

export default defineTool({
  name: "relier_sujet",
  title: "Relier un sujet à des questions",
  description:
    "Pose une compétence ou un projet (« RAG », « Fit & motivation », « Kairo ») sur des questions d'entraînement de la personne, " +
    "ou l'en retire (`retirer`). Une question reliée apparaît sous ce sujet dans « Mes compétences », compte dans `ou_j_en_suis` " +
    "par compétence et sort dans `prochaine_question` filtrée sur ce sujet. Retirer une compétence proposée par Kairo la marque " +
    "retirée (elle ne revient pas). Les questions : leurs `cle` rendues par `prochaine_question`, ou les `id` de `entretien`. " +
    "Demande la confirmation avant d'écrire.",
  input: z.object({
    sujet: z.string().trim().min(1).max(120).describe("Le sujet tel que la personne le nomme."),
    questions: z.array(uuidArg("question")).min(1).max(50).describe("Les questions de la personne (identifiants)."),
    retirer: z.boolean().optional().describe("true : retirer ce sujet de ces questions."),
  }),
  output: z.object({
    statut: z.enum(["relie", "retire", "deja_la", "refusee"]),
    sujet: z.object({ cle: z.string(), titre: z.string() }),
    relies: z.array(z.string()).describe("Titres des questions changées."),
    deja_la: z.array(z.string()).describe("Titres déjà dans cet état : rien d'écrit."),
    annulation: annulationRef,
    message: z.string(),
  }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const remove = input.retirer === true;
    const subject = resolveSubject(input.sujet, await readSubjectCourses(ctx.db));
    if (!subject) throw new KairoError("entree_invalide", "Un sujet se nomme avec des lettres ou des chiffres.");
    const ids = [...new Set(input.questions.map((q) => q.toLowerCase()))];
    const ex = await ctx.db.from("interview_exercise").select("id,title").in("id", ids);
    if (ex.error) throw writeError(ex.error);
    const titles = new Map(((ex.data ?? []) as { id: string; title: string }[]).map((e) => [e.id, inline(e.title, 160)]));
    if (ids.some((id) => !titles.has(id))) {
      throw new KairoError(
        "introuvable",
        "Une de ces questions n'existe pas (ou plus) dans ton compte : relis-les avec `prochaine_question` ou `entretien`.",
      );
    }
    const tags = (await readTagsOf(ctx.db, ids)).filter((t) => t.tag === subject.key);
    const target = remove ? "removed" : "added";
    const changes = ids.flatMap((id) => {
      const row = tags.find((t) => t.exercise_id === id) ?? null;
      if (row?.mode === target || (!row && remove && tagLabelFor(subject.key, subject.label) !== null)) return [];
      return [{ id, row }];
    });
    const sujet = { cle: subject.key, titre: subject.label };
    const unchanged = ids.filter((id) => !changes.some((c) => c.id === id)).map((id) => titles.get(id) ?? "");
    if (!changes.length) {
      return {
        statut: "deja_la" as const,
        sujet,
        relies: [],
        deja_la: unchanged,
        annulation: null,
        message: remove
          ? `Ces questions ne portent pas ${subject.label} : rien d'écrit.`
          : `Ces questions portent déjà ${subject.label} : rien d'écrit.`,
      };
    }
    const list = changes.map((c) => titles.get(c.id) ?? "");
    const question = `${remove ? "Retirer" : "Poser"} « ${inline(subject.label, 80)} » ${remove ? "de" : "sur"} ${changes.length} question${changes.length > 1 ? "s" : ""} ? ${list.join(" ; ")}`;
    const apercu = changes.map((c) => ({
      objet: titles.get(c.id) ?? "",
      avant: remove ? subject.label : null,
      apres: remove ? null : subject.label,
    }));
    if ((await confirmer(ctx, question, apercu)) === "refuse") {
      return {
        statut: "refusee" as const,
        sujet,
        relies: [],
        deja_la: unchanged,
        annulation: null,
        message: "Tu n'as pas confirmé : rien n'a été écrit.",
      };
    }
    await assertWriteAccess(ctx.db);
    const fail = (error: { code?: string; message: string }) => {
      if (missingSchema(error)) return new KairoError("indisponible", SUBJECTS_UNAVAILABLE);
      if (/interview_tag_cap|row_cap/.test(error.message ?? ""))
        return new KairoError("quota_depasse", "Trop de compétences posées sur ce compte.");
      return writeError(error);
    };
    const journal = new Journal();
    const unit = journal.unite(
      `« ${inline(subject.label, 80)} » sur ${changes.length} question${changes.length > 1 ? "s" : ""}`,
      remove ? "retiré" : "posé",
      "remis comme avant",
    );
    for (const c of changes) {
      if (c.row) {
        const up = await ctx.db.from("interview_tag").update({ mode: target }).eq("id", c.row.id);
        if (up.error) throw fail(up.error);
        unit.modification("interview_tag", c.row.id, { mode: c.row.mode }, { mode: target });
      } else {
        const row = {
          id: stableUuid(ctx.user.userId, "relier_sujet", c.id, subject.key),
          exercise_id: c.id,
          tag: subject.key,
          label: tagLabelFor(subject.key, subject.label),
          mode: target,
        };
        const ins = await ctx.db.from("interview_tag").insert(row);
        if (ins.error && ins.error.code !== "23505") throw fail(ins.error);
        unit.ajout("interview_tag", row.id, { ecrit: { exercise_id: row.exercise_id, tag: row.tag, mode: row.mode } });
      }
    }
    const annulation = await enregistrer(ctx, "relier_sujet", journal);
    ctx.log.info("écriture", { action: "relier_sujet", count: changes.length, remove });
    return {
      statut: remove ? ("retire" as const) : ("relie" as const),
      sujet,
      relies: list,
      deja_la: unchanged,
      annulation,
      message: `${subject.label} ${remove ? "retiré de" : "posé sur"} ${changes.length} question${changes.length > 1 ? "s" : ""}.`,
    };
  },

  render(out) {
    return `${out.message}${annulationTexte(out.annulation)}`;
  },
});
