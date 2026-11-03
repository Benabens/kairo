import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { cvRules, ficheOf, KIND_LABEL, liveLines, readChats, readLines, readMessages } from "../../kairo/cv.js";
import { shown } from "../../kairo/cv-mask.js";

export default defineTool({
  name: "mon_cv",
  title: "Mon CV : les lignes",
  description:
    "Liste les lignes du CV de la personne dans Kairo (« Mon CV »), dans l'ordre du CV, numérotées : formations, expériences, puces, " +
    "projets, compétences, activités — avec, pour chacune, ce que contient déjà sa fiche (éléments, à confirmer, messages de la " +
    "discussion). Sert à choisir la ligne pour `fiche_ligne` ou `ajouter_a_la_ligne` (par `ligne_id` ou `numero`). L'en-tête du CV " +
    "(nom, coordonnées) n'est jamais enregistré dans Kairo.",
  input: z.object({}),
  output: z.object({
    lignes: z.array(
      z.object({
        numero: z.number().int(),
        id: z.string(),
        type: z.string(),
        rubrique: z.string().nullable(),
        texte: z.string(),
        sous: z.number().int().nullable().describe("Le numéro de l'entrée dont c'est une puce."),
        fiche: z.object({ elements: z.number().int(), a_confirmer: z.number().int(), messages: z.number().int() }),
      }),
    ),
    hors_cv: z.number().int().describe("Lignes hors du CV actuel (fiche gardée), non numérotées."),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx) {
    const [lines, chats, messages] = await Promise.all([readLines(ctx.db), readChats(ctx.db), readMessages(ctx.db)]);
    const live = liveLines(lines);
    const rank = new Map(live.map((l, i) => [l.id, i + 1]));
    return {
      lignes: live.map((l, i) => {
        const mine = messages.filter((m) => m.lineId === l.id);
        const view = ficheOf(l, lines, chats.get(l.id), mine);
        return {
          numero: i + 1,
          id: l.id,
          type: KIND_LABEL[l.kind] ?? l.kind,
          rubrique: l.section,
          texte: shown(cvRules.firstLine(l.text), 300),
          sous: l.parentId ? (rank.get(l.parentId) ?? null) : null,
          fiche: { elements: view.count, a_confirmer: view.toConfirm, messages: mine.length },
        };
      }),
      hors_cv: lines.length - live.length,
    };
  },

  render(out) {
    if (out.lignes.length === 0) return "Ton CV n'est pas encore découpé dans Kairo : dépose-le dans Mon CV (app.kairocareer.app/cv).";
    const rows = out.lignes.map((l) => {
      const fiche = l.fiche.elements
        ? ` — fiche : ${l.fiche.elements} élément${l.fiche.elements > 1 ? "s" : ""}${l.fiche.a_confirmer ? `, ${l.fiche.a_confirmer} à confirmer` : ""}`
        : "";
      return `${l.sous ? "   " : ""}${l.numero}. [${l.type}] ${l.texte}${fiche}`;
    });
    return [
      ...rows,
      ...(out.hors_cv ? [`(+ ${out.hors_cv} ligne${out.hors_cv > 1 ? "s" : ""} hors du CV actuel, fiche gardée)`] : []),
    ].join("\n");
  },
});
