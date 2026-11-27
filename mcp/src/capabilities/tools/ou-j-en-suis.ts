import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import {
  type Counts,
  itemState,
  readTraining,
  resolveSkill,
  SPACE_LABELS,
  SPACES,
  standing,
  subjectLabel,
} from "../../kairo/entrainement.js";
import { inline } from "../../kairo/tiers.js";
import { competenceArg, espaceArg, questionView } from "./_entrainement.js";

const APP_URL = "https://app.kairocareer.app/entrainement";

const counts = z.object({
  questions: z.number().int(),
  a_revoir: z.number().int().describe("Jour de retour aujourd'hui ou passé."),
  nouvelles: z.number().int(),
  en_cours: z.number().int(),
  maitrisees: z.number().int().describe("Dernière note Bien ou Facile, et une mémoire qui tient trois semaines."),
  faibles: z.number().int().describe("Dernière note Raté ou Difficile."),
  prochain_retour: z.string().nullable(),
});

const toCounts = (c: Counts) => ({
  questions: c.questions,
  a_revoir: c.due,
  nouvelles: c.new,
  en_cours: c.learning,
  maitrisees: c.mastered,
  faibles: c.weak,
  prochain_retour: c.nextDueOn,
});

const ligne = z.object({ cle: z.string(), titre: z.string(), espace: z.string(), retour_le: z.string().nullable() });

export default defineTool({
  name: "ou_j_en_suis",
  title: "Où j'en suis (entraînement)",
  description:
    "Où en est l'entraînement de la personne : par espace (technique, fit, code) et par compétence, ce qui est à revoir " +
    "aujourd'hui, maîtrisé, faible, et ses derniers passages (date, question, note). Compte ses questions et les questions " +
    "vues en vrai qu'elle a déjà travaillées. Même vue que la page Entraînement de l'app.",
  input: z.object({
    espace: espaceArg.optional(),
    competence: competenceArg.optional(),
  }),
  output: z.object({
    jour: z.string(),
    total: counts,
    par_espace: z.array(counts.extend({ espace: z.string(), libelle: z.string() })),
    par_competence: z.array(counts.extend({ competence: z.string() })).describe("Les 15 compétences les plus fournies."),
    a_revoir: z.array(ligne).describe("Les 10 plus en retard."),
    faibles: z.array(ligne).describe("Les 10 dernières notées Raté ou Difficile."),
    historique: z.array(z.object({ le: z.string(), titre: z.string(), note: z.string() })).describe("Les 12 derniers passages."),
    page: z.string(),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const data = await readTraining(ctx.db, ctx.clock.now());
    const skill = input.competence ? resolveSkill(input.competence, data) : null;
    const items = data.items.filter((i) => (!input.espace || i.space === input.espace) && (!skill || i.skills.includes(skill)));
    const s = standing(items, data.today);
    const view = (i: (typeof items)[number]) => {
      const q = questionView(i, data);
      return { cle: i.key, titre: inline(q.titre, 160), espace: q.espace_libelle, retour_le: i.last?.dueOn ?? null };
    };
    const worked = items.filter((i) => i.last);
    const due = worked
      .filter((i) => itemState(i, data.today).due)
      .sort((a, b) => (a.last?.dueOn ?? "").localeCompare(b.last?.dueOn ?? ""))
      .slice(0, 10);
    const weak = worked
      .filter((i) => itemState(i, data.today).level === "weak")
      .sort((a, b) => (b.last?.on ?? "").localeCompare(a.last?.on ?? ""))
      .slice(0, 10);
    const history = [...worked]
      .sort((a, b) => (b.last?.on ?? "").localeCompare(a.last?.on ?? ""))
      .slice(0, 12)
      .map((i) => ({ le: i.last?.on ?? "", titre: view(i).titre, note: ["", "Raté", "Difficile", "Bien", "Facile"][i.last?.grade ?? 0] }));
    return {
      jour: data.today,
      total: toCounts(s.total),
      par_espace: SPACES.filter((sp) => !input.espace || sp === input.espace).map((sp) => ({
        espace: sp,
        libelle: SPACE_LABELS[sp],
        ...toCounts(s.bySpace[sp]),
      })),
      par_competence: s.bySkill.slice(0, 15).map((c) => ({ competence: subjectLabel(c.skill, data), ...toCounts(c) })),
      a_revoir: due.map(view),
      faibles: weak.map(view),
      historique: history,
      page: APP_URL,
    };
  },

  render(out) {
    const t = out.total;
    const lines = [
      `Entraînement au ${out.jour} : ${t.questions} questions — ${t.a_revoir} à revoir, ${t.nouvelles} nouvelles, ${t.maitrisees} maîtrisées, ${t.faibles} faibles.`,
      ...out.par_espace.map(
        (e) => `- ${e.libelle} : ${e.questions} (${e.a_revoir} à revoir, ${e.maitrisees} maîtrisées, ${e.faibles} faibles)`,
      ),
    ];
    if (out.par_competence.length)
      lines.push(`Compétences : ${out.par_competence.map((c) => `${c.competence} ${c.maitrisees}/${c.questions}`).join(" · ")}`);
    if (out.a_revoir.length) lines.push(`À revoir : ${out.a_revoir.map((q) => q.titre).join(" · ")}`);
    if (out.faibles.length) lines.push(`Faibles : ${out.faibles.map((q) => q.titre).join(" · ")}`);
    if (out.historique.length) lines.push(`Derniers passages : ${out.historique.map((h) => `${h.le} ${h.titre} (${h.note})`).join(" · ")}`);
    lines.push(`Dans l'app : ${out.page}`);
    return lines.join("\n");
  },
});
