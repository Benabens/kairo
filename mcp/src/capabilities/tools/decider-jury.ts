import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import type { Changement } from "../../core/interaction.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { cvRules, type Decision, readJury, saveChoices } from "../../kairo/cv.js";
import { carriesMask, shown } from "../../kairo/cv-mask.js";
import { assertWriteAccess } from "../../kairo/ecritures.js";
import { offerArg, requireRead } from "./_cv.js";
import { confirmer } from "./_ecriture.js";

const CHOICE = { garder: "keep", ecarter: "dismiss", modifier: "edit" } as const;
const ETAT: Record<string, string> = { keep: "gardée", dismiss: "écartée", edit: "modifiée (ton texte)" };

/** L'état d'une objection en mots, jamais son texte (l'aperçu ne recopie aucune ligne du CV). */
function etat(d: unknown): string {
  const choice = d && typeof d === "object" ? (d as { choice?: unknown }).choice : undefined;
  return typeof choice === "string" ? (ETAT[choice] ?? "décidée") : "à décider";
}

export default defineTool({
  name: "decider_jury",
  title: "Mon CV : décider des corrections du jury",
  description:
    "Enregistre les décisions de la personne sur les corrections du jury (`resultat_jury`) : garder, écarter, modifier (avec SON texte), " +
    "ou annuler une décision. N'appelle cet outil qu'avec ce que la personne a choisi elle-même, objection par objection — jamais à sa " +
    "place. Une correction « à confirmer » ajoute un mot que ses sources ne prouvent pas : la garder exige `je_confirme: true`, " +
    "seulement si la personne affirme que c'est vrai. Deux juges qui se contredisent sur une ligne : garder l'une écarte l'autre (règle " +
    "de l'app). Rien n'est appliqué au CV ici : la version suit les décisions ; ensuite `pdf_cv_adapte` (offre) ou `appliquer_corrections_cv`. " +
    "Demande d'abord la confirmation (toutes les décisions de l'appel en une fois).",
  input: z.object({
    offre_id: offerArg,
    decisions: z
      .array(
        z.object({
          objection: z.string().trim().min(1).max(8).describe("Identifiant rendu par `resultat_jury` (o1, d1…)."),
          choix: z.enum(["garder", "ecarter", "modifier", "annuler"]),
          texte: z
            .string()
            .trim()
            .min(1)
            .max(2000)
            .optional()
            .describe("Pour « modifier » : le texte de la ligne tel que la personne le veut."),
          je_confirme: z.boolean().optional().describe("Pour une correction à confirmer : la personne affirme que c'est vrai."),
        }),
      )
      .min(1)
      .max(40),
  }),
  output: z.object({
    statut: z.enum(["enregistre", "refusee"]).describe("refusee = la personne n'a pas confirmé : rien n'a été écrit."),
    progression: z.string(),
    annulation: annulationRef,
    message: z.string(),
  }),
  // Une décision peut en remplacer ou en annuler une autre : destructif (annulable ne suffit pas, règles OpenAI).
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const row = await readJury(ctx.db, input.offre_id ?? null);
    if (!row) throw new KairoError("introuvable", "Pas encore de jury : lance-le avec `lancer_jury`.");
    const a = row.adaptation;
    requireRead(a);
    const all = [...a.objections, ...a.requestCorrections];
    const conflicts = cvRules.conflictsOf(all);
    let choices = { decisions: a.decisions, manual: a.manual };
    for (const d of input.decisions) {
      const o = all.find((x) => x.id === d.objection);
      if (!o)
        throw new KairoError("introuvable", `Pas d'objection « ${shown(d.objection, 8)} » dans ce jury : relis-le avec \`resultat_jury\`.`);
      if (d.choix === "annuler") {
        choices = cvRules.choose(choices, all, o.id, null);
        continue;
      }
      if (d.choix !== "ecarter" && !o.correction)
        throw new KairoError("entree_invalide", `${o.id} n'a pas de correction possible : écarte-la, ou corrige la ligne dans l'app.`);
      if (d.choix === "modifier" && !d.texte)
        throw new KairoError("entree_invalide", `Pour modifier ${o.id}, donne le texte de la ligne voulu par la personne (\`texte\`).`);
      // Les notes et coordonnées sortent masquées de `resultat_jury` : une marque recopiée écraserait la vraie valeur.
      if (d.choix === "modifier" && d.texte && carriesMask(d.texte))
        throw new KairoError(
          "entree_invalide",
          `Le texte de ${o.id} contient une note ou une coordonnée masquée : modifie cette ligne dans l'app, où elle s'affiche en clair.`,
        );
      const decision: Decision = {
        choice: CHOICE[d.choix],
        ...(d.texte && d.choix === "modifier" ? { text: d.texte } : {}),
        ...(d.je_confirme ? { confirmed: true } : {}),
      };
      if (decision.choice !== "dismiss" && !cvRules.isDecided(o, decision)) {
        throw new KairoError(
          "entree_invalide",
          `${o.id} ajoute un mot que les sources de la personne ne prouvent pas : ne la garde qu'avec \`je_confirme: true\`, si elle dit que c'est vrai (« Je confirme » dans l'app).`,
        );
      }
      const members = o.line ? (conflicts.get(o.line) ?? []) : [];
      choices =
        decision.choice !== "dismiss" && members.some((m) => m.id === o.id)
          ? cvRules.chooseInConflict(choices, all, members, o.id, decision)
          : cvRules.choose(choices, all, o.id, decision);
    }
    await assertWriteAccess(ctx.db);
    // Ce qui change, objection par objection (un conflit tranché en change aussi une autre).
    const before = a.decisions as Record<string, unknown>;
    const after = choices.decisions as Record<string, unknown>;
    const apercu: Changement[] = all
      .filter((o) => JSON.stringify(before[o.id] ?? null) !== JSON.stringify(after[o.id] ?? null))
      .map((o) => ({ objet: `Correction ${o.id}`, avant: etat(before[o.id]), apres: etat(after[o.id]) }));
    const progressionOf = (c: typeof choices) => {
      const p = cvRules.progressOf({ ...a, ...c });
      return `${p.decided} décidée${p.decided > 1 ? "s" : ""} sur ${p.total}`;
    };
    const n = apercu.length;
    if (n === 0) {
      return {
        statut: "enregistre" as const,
        progression: progressionOf(a),
        annulation: null,
        message: `Rien ne change : ces décisions sont déjà enregistrées (${progressionOf(a)}).`,
      };
    }
    if (
      (await confirmer(
        ctx,
        `Enregistrer ${n > 1 ? `ces ${n} décisions` : "cette décision"} sur les corrections du jury ? Rien n'est appliqué à ton CV ici.`,
        apercu,
      )) === "refuse"
    ) {
      return {
        statut: "refusee" as const,
        progression: progressionOf(a),
        annulation: null,
        message: "Tu n'as pas confirmé : aucune décision enregistrée.",
      };
    }
    const saved = await saveChoices(ctx.db, row, choices);
    const journal = new Journal();
    journal
      .unite(n > 1 ? `${n} décisions du jury` : "Une décision du jury", "enregistrées", "remises comme avant")
      .modification("cv_adaptation", a.id, saved.avant, { decisions: choices.decisions, manual: choices.manual }, saved.depuis);
    const annulation = await enregistrer(ctx, "decider_jury", journal);
    ctx.log.info("écriture", { action: "decider_jury", n: input.decisions.length });
    const progression = progressionOf(choices);
    const next =
      a.scope === "base"
        ? "Quand la personne est prête : `appliquer_corrections_cv` (avec sa confirmation)."
        : "Quand la personne est prête : `pdf_cv_adapte`.";
    return { statut: "enregistre" as const, progression, annulation, message: `Décisions enregistrées (${progression}). ${next}` };
  },

  render(out) {
    return `${out.message}${annulationTexte(out.annulation)}`;
  },
});
