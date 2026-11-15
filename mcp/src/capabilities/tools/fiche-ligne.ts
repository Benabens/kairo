import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { cvRules, ficheOf, KIND_LABEL, readChats, readLines, readMessages, resolveLine } from "../../kairo/cv.js";
import { shown } from "../../kairo/cv-mask.js";
import { uuidArg } from "./_ecriture.js";

const STATE: Record<string, string> = {
  queued: "en_file",
  done: "pret",
  quota: "quota",
  cap: "en_pause",
  closed: "fermee",
  error: "echec",
};

export default defineTool({
  name: "fiche_ligne",
  title: "Mon CV : la fiche d'une ligne",
  description:
    "Lit la fiche d'une ligne du CV (« Mon CV ») : ce que Kairo a rangé de la discussion — contexte, ce que j'ai fait, résultats, stack, " +
    "liens, questions probables et réponses, pièges —, chaque élément avec ses sources (ce que la personne a dit, ce qui a été ajouté " +
    "depuis Claude, son ancienne fiche) et ce qui reste « à confirmer » (avec la raison). Puis les derniers messages de la discussion. " +
    "La ligne : `ligne_id`, ou `numero` (rendu par `mon_cv`). À montrer à la personne telle quelle : un élément à confirmer n'est pas un fait.",
  input: z.object({
    ligne_id: uuidArg("ligne_id").optional().describe("Identifiant de la ligne (rendu par `mon_cv`)."),
    numero: z.number().int().min(1).max(300).optional().describe("À défaut : son numéro dans `mon_cv` (1 = la première ligne du CV)."),
  }),
  output: z.object({
    ligne: z.object({ id: z.string(), type: z.string(), texte: z.string() }),
    etat: z
      .enum(["pas_commencee", "en_file", "pret", "quota", "en_pause", "fermee", "echec"])
      .describe("Le dernier tour de la discussion."),
    fiche: z.array(
      z.object({
        rubrique: z.string(),
        elements: z.array(
          z.object({
            texte: z.string(),
            reponse: z.string().optional(),
            dire_plutot: z.string().optional(),
            pourquoi: z.string().optional(),
            lien: z.string().optional(),
            par: z.enum(["toi", "kairo", "cv"]),
            sources: z.array(z.string()),
            a_confirmer: z.string().nullable().describe("Pourquoi c'est à confirmer, ou null."),
          }),
        ),
      }),
    ),
    sources_anciennes: z.array(z.object({ libelle: z.string(), texte: z.string() })),
    discussion: z.array(z.object({ auteur: z.string(), texte: z.string(), date: z.string() })).describe("Les 12 derniers messages."),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const lines = await readLines(ctx.db);
    const line = resolveLine(lines, input);
    const [chats, messages] = await Promise.all([readChats(ctx.db), readMessages(ctx.db, line.id)]);
    const chat = chats.get(line.id);
    const view = ficheOf(line, lines, chat, messages);
    const who = (m: (typeof messages)[number]) =>
      m.author === "kairo"
        ? "Kairo"
        : m.author === "claude"
          ? `Ajouté depuis Claude${m.title ? ` (« ${shown(m.title, 80)} »)` : ""}`
          : m.via === "voice"
            ? "Toi, à la voix"
            : "Toi";
    const sheet = cvRules.parseSheet(line.sheet);
    const legacy = [sheet.notes, ...Object.values((sheet.story as Record<string, string>) ?? {})].filter(
      (s): s is string => typeof s === "string" && Boolean(s.trim()),
    );
    return {
      ligne: { id: line.id, type: KIND_LABEL[line.kind] ?? line.kind, texte: shown(line.text, 600) },
      etat: (chat?.status ? (STATE[chat.status] ?? "pret") : "pas_commencee") as "pas_commencee",
      fiche: cvRules.FICHE_PARTS.filter((p) => view.parts[p]?.length).map((p) => ({
        rubrique: cvRules.PART_LABEL[p],
        elements: view.parts[p].map((it) => ({
          texte: shown(it.text, 600),
          ...(it.answer !== undefined ? { reponse: shown(it.answer, 2000) } : {}),
          ...(it.say ? { dire_plutot: shown(it.say, 600) } : {}),
          ...(it.why ? { pourquoi: shown(it.why, 600) } : {}),
          // Une adresse http(s) sans blanc, masquée comme le reste ; un `mailto:` ou un saut de ligne n'en est pas une (phase 9).
          ...(it.url && /^https?:\/\/[^\s\p{Cc}]+$/iu.test(it.url) ? { lien: shown(it.url, 500) } : {}),
          par: it.by === "you" ? ("toi" as const) : it.by === "cv" ? ("cv" as const) : ("kairo" as const),
          sources: [...new Set(it.sources.map((s) => s.label))],
          a_confirmer: it.toConfirm
            ? it.missing.length
              ? `Aucune source ne donne ${it.missing.map((n) => `« ${shown(n, 60)} »`).join(", ")}`
              : "Plus de source vérifiée pour ce fait"
            : null,
        })),
      })),
      sources_anciennes: legacy.length ? [{ libelle: "Tes notes (ancienne fiche)", texte: shown(legacy.join(" · "), 1200) }] : [],
      discussion: messages.slice(-12).map((m) => ({ auteur: who(m), texte: shown(m.body, 1200), date: m.createdAt.slice(0, 10) })),
    };
  },

  render(out) {
    const head = `[${out.ligne.type}] ${out.ligne.texte}`;
    const state = out.etat === "en_file" ? "\n(Kairo range la fiche et prépare sa question : relis dans une minute.)" : "";
    const fiche = out.fiche.length
      ? out.fiche
          .map((r) => {
            const items = r.elements.map((e) => {
              const extra = [
                e.reponse !== undefined ? `réponse : ${e.reponse || "(pas encore)"}` : "",
                e.dire_plutot ? `dire plutôt : ${e.dire_plutot}` : "",
                e.lien ?? "",
              ]
                .filter(Boolean)
                .join(" — ");
              const conf = e.a_confirmer ? ` [à confirmer : ${e.a_confirmer}]` : "";
              const src = e.sources.length ? ` (d'après : ${e.sources.join(", ")})` : "";
              return `- ${e.texte}${extra ? ` — ${extra}` : ""}${conf}${src}`;
            });
            return [`${r.rubrique} :`, ...items].join("\n");
          })
          .join("\n\n")
      : "La fiche est vide : la discussion n'a pas encore commencé.";
    const talk = out.discussion.length
      ? ["", "Discussion (derniers messages) :", ...out.discussion.map((m) => `${m.auteur} : ${m.texte}`)].join("\n")
      : "";
    return [head + state, "", fiche, talk].filter((s) => s !== undefined).join("\n");
  },
});
