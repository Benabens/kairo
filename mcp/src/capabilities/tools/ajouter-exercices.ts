import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, ENFANTS_EXERCICE, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, stableUuid, writeError } from "../../kairo/ecritures.js";
import { interviewById } from "../../kairo/rattachement.js";
import {
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  type ExerciseFields,
  exercisesOf,
  insertExercise,
  mcpImportKey,
  parseExercise,
  titleKey,
} from "../../kairo/saisie.js";
import { readSubjectCourses, resolveSubject, type SubjectCourse, tagLabelFor } from "../../kairo/sujets.js";
import { inline } from "../../kairo/tiers.js";
import { confirmer, uuidArg } from "./_ecriture.js";
import { CAPTURES_HORS_MCP, entretienSaisi, entretienSaisiOf, interviewLabel, RIEN_INVENTE } from "./_saisie.js";

/** Bornes de la base (142) : `statement` ≤ 50 000, listes ≤ 60 entrées, position ≤ 999. */
const STATEMENT_MAX = 50000;
const lines = (what: string) => z.array(z.string().trim().min(1).max(2000)).max(60).optional().describe(what);

const exercice = z.object({
  titre: z.string().trim().min(1).max(200).describe("Titre de l'exercice tel qu'il est donné (« Question 1 — Sliding window »)."),
  enonce: z.string().max(STATEMENT_MAX).optional().describe("L'énoncé COMPLET, recopié mot pour mot (sans résumer)."),
  exemples: z
    .array(z.string().trim().min(1).max(5000))
    .max(30)
    .optional()
    .describe("Les exemples de l'énoncé (entrée / sortie / explication), un par élément, recopiés. Ajoutés à la fin de l'énoncé."),
  regles: lines("Règles et limites de l'énoncé (contraintes sur les entrées, limites de temps / mémoire), une par élément, recopiées."),
  signature: z.string().max(500).optional().describe("La signature de la fonction à écrire, si l'énoncé la donne."),
  code_de_depart: z.string().max(50000).optional().describe("Le code fourni par l'énoncé (squelette), s'il y en a un."),
  difficulte: z.enum(DIFFICULTIES).optional().describe("easy / medium / hard — seulement si la source ou la personne le dit."),
  format: z.string().max(80).optional().describe("Forme de l'exercice (« code », « QCM », « question orale »…), si elle est donnée."),
  resume: z.string().max(1000).optional().describe("Résumé en une phrase, seulement si la personne en donne un."),
  temps_limite_minutes: z.number().int().min(1).max(600).optional().describe("Temps imparti à cet exercice, s'il est donné."),
  pieges: lines("Pièges notés par la personne."),
  a_retravailler: lines("Ce que la personne veut retravailler."),
  espace: z
    .enum(["technique", "fit", "code"])
    .optional()
    .describe(
      "Espace d'entraînement, SEULEMENT si la personne le dit (« range-la dans fit ») : sinon Kairo le déduit (code si signature, " +
        "code de départ ou format de code ; fit si comportemental ; technique sinon).",
    ),
  competences: z
    .array(z.string().trim().min(1).max(120))
    .max(5)
    .optional()
    .describe(
      "Les compétences ou projets de la question, nommés comme la personne les nomme (« RAG », « Fit & motivation », « Kairo ») : " +
        "elle apparaît sous ces sujets dans « Mes compétences ». Seulement ceux que la source ou la personne donnent.",
    ),
});

export default defineTool({
  name: "ajouter_exercices",
  title: "Ajouter des exercices à un entretien",
  description:
    "Ajoute un ou plusieurs exercices (énoncés d'un test, questions d'un entretien) à un entretien noté dans Kairo, à la suite " +
    "de ceux qui y sont déjà — comme « Ajouter un exercice » dans sa fiche. Chaque exercice : titre, énoncé complet recopié, " +
    "exemples, règles et limites, signature, code de départ, difficulté, format. Un exercice au même titre déjà présent n'est " +
    "pas ajouté deux fois. Demande la confirmation avant d'écrire. L'entretien : `ajouter_entretien` (id rendu) ou `entretiens`. " +
    `${RIEN_INVENTE} Une borne, une difficulté ou un exemple absents de la source restent absents. ${CAPTURES_HORS_MCP}`,
  input: z.object({
    entretien_id: uuidArg("entretien_id").describe("Identifiant de l'entretien (rendu par `ajouter_entretien` ou `entretiens`)."),
    exercices: z.array(exercice).min(1).max(20).describe("Dans l'ordre de l'énoncé."),
  }),
  output: z.object({
    statut: z
      .enum(["ajoute", "deja_la", "refusee"])
      .describe("deja_la = tous ces exercices y sont déjà : rien d'écrit ; refusee = rien d'écrit."),
    entretien: entretienSaisi,
    ajoutes: z.array(z.object({ id: z.string().describe("Pour `ajouter_reponse`."), titre: z.string(), numero: z.number().int() })),
    deja_la: z.array(z.string()).describe("Titres déjà présents dans cet entretien : non ajoutés."),
    annulation: annulationRef,
    message: z.string(),
  }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, { entretien_id, exercices }) {
    const interview = await interviewById(ctx.db, entretien_id);
    const existing = await exercisesOf(ctx.db, interview.id);
    const known = new Set(existing.map((e) => titleKey(e.title)));
    const label = interviewLabel(interview);

    const seen = new Set<string>();
    const planned: {
      fields: ExerciseFields;
      key: string;
      space: "technique" | "fit" | "code" | null;
      skills: { key: string; label: string }[];
    }[] = [];
    let courses: SubjectCourse[] | null = null;
    const skillsOf = async (names: readonly string[] = []) => {
      if (!names.length) return [];
      courses ??= await readSubjectCourses(ctx.db).catch(() => []);
      const out = new Map<string, string>();
      for (const n of names) {
        const s = resolveSubject(n, courses);
        if (!s) throw new KairoError("entree_invalide", `« ${inline(n, 60)} » : une compétence se nomme avec des lettres ou des chiffres.`);
        out.set(s.key, s.label);
      }
      return [...out].map(([key, label]) => ({ key, label }));
    };
    const skipped: string[] = [];
    for (const x of exercices) {
      const statement = [x.enonce?.trim(), ...(x.exemples ?? []).map((e, i) => `Exemple ${i + 1} :\n${e}`)].filter(Boolean).join("\n\n");
      if (statement.length > STATEMENT_MAX) {
        throw new KairoError("entree_invalide", `« ${inline(x.titre, 80)} » : énoncé et exemples dépassent 50 000 caractères.`);
      }
      const fields = parseExercise({
        title: x.titre,
        difficulty: x.difficulte,
        format: x.format,
        summary: x.resume,
        statement: statement || null,
        rules: x.regles,
        pitfalls: x.pieges,
        toPractice: x.a_retravailler,
        signature: x.signature,
        starterCode: x.code_de_depart,
        timeLimitMinutes: x.temps_limite_minutes,
      });
      const key = titleKey(fields.title);
      if (seen.has(key)) {
        throw new KairoError("entree_invalide", `Deux exercices s'appellent « ${inline(fields.title, 80)} » : distingue leurs titres.`);
      }
      seen.add(key);
      if (known.has(key)) skipped.push(inline(fields.title, 200));
      else planned.push({ fields, key, space: x.espace ?? null, skills: await skillsOf(x.competences) });
    }
    const entretien = entretienSaisiOf(interview);
    if (planned.length === 0) {
      return {
        statut: "deja_la" as const,
        entretien,
        ajoutes: [],
        deja_la: skipped,
        annulation: null,
        message: `Ces exercices sont déjà dans « ${label} » : rien n'a été ajouté.`,
      };
    }
    const start = existing.reduce((m, e) => Math.max(m, e.position + 1), 0);
    if (start + planned.length - 1 > 999) throw new KairoError("entree_invalide", "Cet entretien a déjà le nombre maximal d'exercices.");
    await assertWriteAccess(ctx.db);

    const describe = (f: ExerciseFields, i: number) => {
      const tags = [
        f.difficulty ? DIFFICULTY_LABELS[f.difficulty].toLowerCase() : null,
        f.statement ? `énoncé de ${f.statement.length.toLocaleString("fr-FR")} caractères` : "sans énoncé",
        f.rules.length ? `${f.rules.length} règle${f.rules.length > 1 ? "s" : ""}` : null,
        f.signature ? "signature" : null,
      ].filter(Boolean);
      const skills = planned[i]?.skills.map((s) => s.label) ?? [];
      return `${existing.length + i + 1}. ${inline(f.title, 120)} (${tags.join(", ")})${skills.length ? ` · ${skills.join(", ")}` : ""}`;
    };
    const question = [
      `Ajouter ${planned.length} exercice${planned.length > 1 ? "s" : ""} à « ${label} » ?`,
      planned.map((p, i) => describe(p.fields, i)).join(" ; "),
      skipped.length
        ? `Déjà présent${skipped.length > 1 ? "s" : ""}, non ajouté${skipped.length > 1 ? "s" : ""} : ${skipped.join(", ")}.`
        : "",
    ]
      .filter(Boolean)
      .join(" ");
    const apercu = planned.map((p, i) => ({ objet: `Exercices de « ${label} »`, avant: null, apres: `+ ${describe(p.fields, i)}` }));
    if ((await confirmer(ctx, question, apercu)) === "refuse") {
      return {
        statut: "refusee" as const,
        entretien,
        ajoutes: [],
        deja_la: skipped,
        annulation: null,
        message: "Tu n'as pas confirmé : rien n'a été ajouté.",
      };
    }

    const ajoutes: { id: string; titre: string; numero: number }[] = [];
    const nouveaux: { id: string; titre: string; tags: { id: string; exercise_id: string; tag: string; mode: string }[] }[] = [];
    for (const [i, p] of planned.entries()) {
      const id = stableUuid(ctx.user.userId, "ajouter_exercices", interview.id, p.key);
      // Rejeu (id déjà là) : l'exercice est écrit, on le compte avec les autres (mais ce n'est pas cet appel qui l'a créé).
      const created = await insertExercise(ctx.db, {
        id,
        importKey: mcpImportKey("exercise", interview.id, p.key),
        interviewId: interview.id,
        position: start + i,
        fields: p.fields,
        space: p.space,
      });
      ajoutes.push({ id, titre: inline(p.fields.title, 200), numero: existing.length + i + 1 });
      const tags: { id: string; exercise_id: string; tag: string; mode: string }[] = [];
      if (created) {
        for (const sk of p.skills) {
          const row = {
            id: stableUuid(ctx.user.userId, "ajouter_exercices", id, sk.key),
            exercise_id: id,
            tag: sk.key,
            label: tagLabelFor(sk.key, sk.label),
            mode: "added",
          };
          const ins = await ctx.db.from("interview_tag").insert(row);
          if (ins.error && ins.error.code !== "23505") throw writeError(ins.error);
          tags.push({ id: row.id, exercise_id: id, tag: sk.key, mode: "added" });
        }
        nouveaux.push({ id, titre: inline(p.fields.title, 120), tags });
      }
    }
    // Une unité par exercice : celui qui a reçu une réponse ou une capture depuis reste, les autres partent.
    const journal = new Journal();
    if (nouveaux.length) {
      const lus = await ctx.db
        .from("interview_exercise")
        .select("id,updated_at")
        .in(
          "id",
          nouveaux.map((n) => n.id),
        );
      const depuis = new Map(((lus.data ?? []) as { id: string; updated_at: string }[]).map((r) => [r.id, r.updated_at]));
      for (const n of nouveaux) {
        const unit = journal.unite(n.titre, `dans « ${label} »`, "retiré");
        // Ses compétences partent avec lui (posées par cette écriture : la garde « sans enfants » les ignore).
        for (const t of n.tags) unit.ajout("interview_tag", t.id, { ecrit: { exercise_id: t.exercise_id, tag: t.tag, mode: t.mode } });
        unit.ajout("interview_exercise", n.id, { depuis: depuis.get(n.id), sans_enfants: ENFANTS_EXERCICE });
      }
    }
    const annulation = await enregistrer(ctx, "ajouter_exercices", journal);
    ctx.log.info("écriture", { action: "ajouter_exercices", count: ajoutes.length });
    return {
      statut: "ajoute" as const,
      entretien,
      ajoutes,
      deja_la: skipped,
      annulation,
      message: [
        `${ajoutes.length} exercice${ajoutes.length > 1 ? "s" : ""} ajouté${ajoutes.length > 1 ? "s" : ""} à « ${label} ».`,
        skipped.length ? `Déjà là : ${skipped.join(", ")}.` : "",
        "Une réponse (ton code) : `ajouter_reponse`. Captures : dans l'app.",
      ]
        .filter(Boolean)
        .join(" "),
    };
  },

  render(out) {
    const rows = out.ajoutes.map((a) => `${a.numero}. ${a.titre} · exercice ${a.id}`);
    return [`${out.message}${annulationTexte(out.annulation)}`, ...rows].join("\n");
  },
});
