import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { addMaterial, cvRules, KIND_LABEL, MATERIAL_KIND, readLines, resolveLine } from "../../kairo/cv.js";
import { shown } from "../../kairo/cv-mask.js";
import { assertWriteAccess } from "../../kairo/ecritures.js";
import { confirmer, uuidArg } from "./_ecriture.js";

const NATURE_LABEL = {
  texte: "texte",
  notes: "notes",
  depot: "résumé d'un dépôt de code",
  document: "résumé d'un document",
  conversation: "résumé d'une conversation",
} as const;

export default defineTool({
  name: "ajouter_a_la_ligne",
  title: "Mon CV : ajouter du matériau à une ligne",
  description:
    "Ajoute du matériau à une ligne du CV dans Kairo : un texte, des notes, le résumé d'un dépôt de code, d'un document ou d'une " +
    "conversation qui parle de ce projet ou de cette expérience. Il apparaît dans la discussion de la ligne comme une source " +
    "(« ajouté depuis Claude ») et Kairo met la fiche de la ligne à jour (de quelques secondes à une ou deux minutes). 20 000 " +
    "caractères au plus ; Kairo lit d'abord le plus récent de la discussion (30 000 caractères en tout) : pour un dépôt ou un long " +
    "document, envoie un résumé de ce que la personne y a fait plutôt que le texte entier. N'y mets que ce que la " +
    "personne a fait ou dit elle-même, sans rien inventer : chaque chiffre de la fiche devra venir d'une source. Jamais de note " +
    "scolaire ni de coordonnée. La ligne : `ligne_id` ou `numero` (de `mon_cv`). Demande la confirmation avant d'écrire.",
  input: z.object({
    ligne_id: uuidArg("ligne_id").optional().describe("Identifiant de la ligne (rendu par `mon_cv`)."),
    numero: z.number().int().min(1).max(300).optional().describe("À défaut : son numéro dans `mon_cv`."),
    nature: z
      .enum(["texte", "notes", "depot", "document", "conversation"])
      .describe("Ce que c'est : texte, notes, depot (résumé d'un dépôt de code), document, conversation."),
    titre: z.string().trim().max(200).optional().describe("Un titre court (« Dépôt nanosynex », « Rapport de stage »)."),
    contenu: z.string().trim().min(1).max(20000).describe("Le matériau, 20 000 caractères au plus (résume au-delà)."),
  }),
  output: z.object({
    statut: z.enum(["ajoute", "refusee"]),
    ligne: z.object({ id: z.string(), texte: z.string() }),
    message: z.string(),
  }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },

  async run(ctx, input) {
    const lines = await readLines(ctx.db);
    const line = resolveLine(lines, input);
    const label = `[${KIND_LABEL[line.kind] ?? line.kind}] « ${shown(cvRules.firstLine(line.text), 120)} »`;
    const out = { ligne: { id: line.id, texte: shown(cvRules.firstLine(line.text), 300) } };
    await assertWriteAccess(ctx.db);
    const what = `${NATURE_LABEL[input.nature]}${input.titre ? ` « ${shown(input.titre, 80)} »` : ""}, ${input.contenu.length.toLocaleString("fr-FR")} caractères`;
    if (
      (await confirmer(ctx, `Ajouter ce ${what} à la ligne ${label} de ton CV ? Kairo s'en servira comme source pour sa fiche.`)) ===
      "refuse"
    ) {
      return { ...out, statut: "refusee" as const, message: "Tu n'as pas confirmé : rien n'a été ajouté." };
    }
    await addMaterial(ctx.db, line.id, input.titre ?? "", MATERIAL_KIND[input.nature], input.contenu);
    ctx.log.info("écriture", { action: "ajouter_a_la_ligne" });
    return {
      ...out,
      statut: "ajoute" as const,
      message: `Ajouté à la ligne ${label} (« ajouté depuis Claude » dans sa discussion). Kairo met la fiche à jour : relis-la avec \`fiche_ligne\` dans une minute.`,
    };
  },

  render(out) {
    return out.message;
  },
});
