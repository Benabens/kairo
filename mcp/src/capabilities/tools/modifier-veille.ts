import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, writeError } from "../../kairo/ecritures.js";
import { PAS_ENCORE } from "../../kairo/lecture.js";
import { inline } from "../../kairo/tiers.js";
import { cleanSkills, cleanSourceUrl, colonneAbsente, MAX_NOTES, readRow, toPost } from "../../kairo/veille.js";
import { depositImage, IMAGE_BASE64_MAX, imagePath } from "../../kairo/veille-capture.js";
import { uuidArg } from "./_ecriture.js";
import { CIBLE_INPUT, COMPETENCES, captureDe, cibleDe, FICHE_SORTIE, ficheSortie, imageDe } from "./_veille.js";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SANS_CAPTURE = { image_path: null, image_mime: null, image_bytes: null, image_sha256: null };
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export default defineTool({
  name: "modifier_veille",
  title: "Modifier une fiche de veille",
  description:
    "Modifie une fiche de veille privée du compte Kairo (Leviers › Veille compétences ; son `id` vient de `veille_competences` ou " +
    "`ajouter_veille`) ; seule une nouvelle capture donnée par `image_url` est téléchargée (lecture seule) depuis ce site public, " +
    "rien n'est publié ni envoyé. Seuls les " +
    "champs donnés changent ; une liste donnée (competences, priorites, projets, sources) REMPLACE l'ancienne. Pour cocher ou " +
    "décocher un projet sans réécrire la liste : `cocher` avec son titre. `role` vide (null) : la fiche redevient un simple post. " +
    "Capture : `image_url` ou `image_base64` la remplace, `retirer_capture: true` l'enlève. Écrit sans demander de confirmation " +
    "(fiche privée du compte) et s'annule 7 jours par `annuler`.",
  input: z.object({
    id: uuidArg("la fiche (rendu par `veille_competences` ou `ajouter_veille`)"),
    resume: z.string().trim().min(10).max(600).optional(),
    competences: COMPETENCES.optional().describe(
      "La liste complète des compétences citées. Tableau, ou texte (une par ligne ou séparées par des virgules).",
    ),
    auteur: z.string().trim().min(1).max(200).nullable().optional(),
    lien: z.string().trim().url().max(2000).nullable().optional().describe("Adresse https du post (null : l'enlever)."),
    date_post: z.string().trim().regex(DAY, "AAAA-MM-JJ").nullable().optional(),
    ...CIBLE_INPUT,
    role: CIBLE_INPUT.role.unwrap().nullable().optional().describe("Le rôle visé ; null : la fiche redevient un simple post."),
    notes: z.string().trim().max(MAX_NOTES).nullable().optional().describe("Les notes (null : les effacer)."),
    cocher: z
      .array(
        z.object({
          projet: z.string().trim().min(1).max(200).describe("Le titre du projet, tel qu'il est sur la fiche."),
          fait: z.boolean(),
        }),
      )
      .max(30)
      .optional()
      .describe("Cocher (fait: true) ou décocher des projets de la fiche, par leur titre."),
    image_url: z
      .string()
      .trim()
      .url()
      .max(2000)
      .optional()
      .describe("Nouvelle capture : adresse https publique d'une image PNG, JPEG ou WebP."),
    image_base64: z.string().max(IMAGE_BASE64_MAX).optional().describe("Nouvelle capture encodée en base64 (4 Mo au plus)."),
    retirer_capture: z.boolean().optional().describe("true : enlève la capture de la fiche."),
  }),
  output: z.object({
    statut: z.enum(["modifiee", "inchangee"]).describe("inchangee = rien à changer : rien d'écrit."),
    fiche: FICHE_SORTIE,
    changements: z.array(z.string()).describe("Ce qui a changé, en mots."),
    capture: z.object({ statut: z.enum(["gardee", "aucune", "refusee", "retiree"]), raison: z.string().nullable() }),
    annulation: annulationRef,
    message: z.string(),
  }),
  // Une liste donnée REMPLACE l'ancienne : écrasement, donc destructif.
  // Monde ouvert : `image_url` fait télécharger l'image par le serveur sur un site tiers (`fetchImage`).
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
  solo:
    "modifier une fiche de sa veille ne touche que cette fiche privée du compte, à la demande de la personne ; l'état d'avant " +
    "revient 7 jours par `annuler`.",

  async run(ctx, input) {
    if (input.image_url && input.image_base64)
      throw new KairoError("entree_invalide", "Donne la capture une seule fois : image_url OU image_base64.");
    if (input.retirer_capture && (input.image_url || input.image_base64)) {
      throw new KairoError("entree_invalide", "Retirer la capture ou en donner une nouvelle : pas les deux.");
    }
    let row: Record<string, unknown> | null;
    try {
      row = await readRow(ctx.db, input.id);
    } catch (e) {
      const err = e as { code?: string };
      if (err.code === "PGRST205" || err.code === "42P01") throw new KairoError("indisponible", PAS_ENCORE("La veille compétences"));
      if (colonneAbsente(err))
        throw new KairoError("indisponible", "Les cibles de compétences ne sont pas encore ouvertes sur ton compte.");
      throw writeError(e as never);
    }
    if (!row) throw new KairoError("introuvable", "Cette fiche n'est pas (ou plus) dans ta veille : reprends `veille_competences`.");
    const post = toPost(row);

    // Ce qui est demandé, nettoyé comme l'app.
    const apres: Record<string, unknown> = {};
    const skills = input.competences ? cleanSkills(input.competences) : post.skills;
    if (input.competences && !skills.length) throw new KairoError("entree_invalide", "Indique au moins une compétence citée par le post.");
    const cible = cibleDe({ ...input, priorites: input.priorites }, skills);
    if (input.competences || input.priorites) apres.skills = cible.skills;
    Object.assign(apres, cible.colonnes);
    if (input.resume !== undefined) apres.summary = input.resume.replace(/\s+/g, " ").trim();
    if (input.auteur !== undefined) apres.author = input.auteur;
    if (input.date_post !== undefined) apres.posted_on = input.date_post;
    if (input.lien !== undefined) {
      const url = input.lien === null ? null : cleanSourceUrl(input.lien);
      if (input.lien !== null && !url) throw new KairoError("entree_invalide", "L'adresse du post doit commencer par https://.");
      apres.source_url = url;
    }
    if (input.cocher?.length) {
      const projects = (cible.projects ?? post.projects).map((p) => ({ ...p }));
      for (const c of input.cocher) {
        const p = projects.find((x) => x.title.toLowerCase() === c.projet.toLowerCase());
        if (!p) {
          throw new KairoError(
            "entree_invalide",
            `Pas de projet « ${inline(c.projet, 80)} » sur cette fiche. Ses projets : ${projects.map((x) => `« ${inline(x.title, 60)} »`).join(", ") || "aucun"}.`,
          );
        }
        p.done = c.fait;
      }
      apres.projects = projects;
    }
    // Une liste de compétences qui change : les priorités restent celles des compétences gardées.
    if (apres.skills && apres.skill_priority === undefined && Object.keys(post.priority).length) {
      const kept = Object.fromEntries(Object.entries(post.priority).filter(([k]) => (apres.skills as string[]).includes(k)));
      if (!same(kept, post.priority)) apres.skill_priority = kept;
    }

    await assertWriteAccess(ctx.db);
    const capture = input.retirer_capture ? null : await captureDe(ctx, input);
    if (capture?.image) Object.assign(apres, imageDe(imagePath(ctx.user.userId, post.id, capture.image.mime), capture.image));
    if (input.retirer_capture && post.imagePath) Object.assign(apres, SANS_CAPTURE);

    // Seulement ce qui change vraiment.
    for (const k of Object.keys(apres)) if (same(apres[k], row[k])) delete apres[k];
    const captureOut = input.retirer_capture
      ? { statut: post.imagePath ? ("retiree" as const) : ("aucune" as const), raison: null }
      : (capture?.sortie ?? { statut: "aucune" as const, raison: null });
    const role = "role" in apres ? (apres.role as string | null) : post.role;
    const finalSkills = (apres.skills as string[] | undefined) ?? post.skills;
    const aCapture = (c: { statut: string }) => (c.statut === "retiree" ? false : c.statut === "gardee" ? true : Boolean(post.imagePath));
    if (!Object.keys(apres).length) {
      return {
        statut: "inchangee" as const,
        fiche: ficheSortie(post.id, post.summary, finalSkills, role, Boolean(post.imagePath)),
        changements: [],
        capture: captureOut,
        annulation: null,
        message:
          captureOut.statut === "refusee"
            ? `Rien n'a changé : la capture n'a pas été gardée (${captureOut.raison})`
            : "Rien à changer sur cette fiche.",
      };
    }

    const avant = Object.fromEntries(Object.keys(apres).map((k) => [k, row[k] ?? null]));
    const up = await ctx.db.from("skill_post").update(apres).eq("id", post.id).select("id");
    if (up.error) {
      if (colonneAbsente(up.error))
        throw new KairoError("indisponible", "Les cibles de compétences ne sont pas encore ouvertes sur ton compte.");
      if (/skill_post_source_one/.test(up.error.message ?? ""))
        throw new KairoError("conflit", "Une autre fiche de ta veille a déjà cette adresse.");
      throw writeError(up.error);
    }
    if (!((up.data ?? []) as unknown[]).length) throw new KairoError("introuvable", "Cette fiche n'est plus dans ta veille.");
    let captureFinal: { statut: "gardee" | "aucune" | "refusee" | "retiree"; raison: string | null } = captureOut;
    if (capture?.image) {
      try {
        await depositImage(ctx.db, post.id, capture.image);
      } catch (e) {
        // L'ancienne capture revient ; le reste de la modification tient.
        const back = Object.fromEntries(Object.keys(SANS_CAPTURE).map((k) => [k, row[k] ?? null]));
        await ctx.db.from("skill_post").update(back).eq("id", post.id);
        for (const k of Object.keys(SANS_CAPTURE)) {
          delete apres[k];
          delete avant[k];
        }
        captureFinal = { statut: "refusee", raison: e instanceof KairoError ? e.message : "La capture n'a pas pu être déposée." };
      }
    }

    const changements = libelles(apres, captureFinal.statut);
    const journal = new Journal();
    journal
      .unite(`Fiche de veille « ${inline(role ?? post.summary, 100)} »`, "modifiée", "remise comme avant")
      .modification("skill_post", post.id, avant, apres);
    const annulation = Object.keys(apres).length ? await enregistrer(ctx, "modifier_veille", journal) : null;
    ctx.log.info("écriture", { action: "modifier_veille", champs: Object.keys(apres).length, capture: captureFinal.statut });
    const fiche = ficheSortie(post.id, (apres.summary as string | undefined) ?? post.summary, finalSkills, role, aCapture(captureFinal));
    return {
      statut: "modifiee" as const,
      fiche,
      changements,
      capture: captureFinal,
      annulation,
      message:
        `Fiche ${fiche.role ? `« ${fiche.role} » ` : ""}modifiée : ${changements.join(", ") || "rien"}.` +
        (captureFinal.statut === "refusee" ? ` Capture non gardée : ${captureFinal.raison}` : ""),
    };
  },

  render(out) {
    return `${out.message}${annulationTexte(out.annulation)}`;
  },
});

const LIBELLES: Record<string, string> = {
  summary: "résumé",
  skills: "compétences",
  author: "auteur",
  source_url: "adresse du post",
  posted_on: "date du post",
  role: "rôle visé",
  skill_priority: "priorités",
  projects: "projets",
  sources: "sources",
  notes: "notes",
};

function libelles(apres: Record<string, unknown>, capture: string): string[] {
  const out = Object.keys(apres)
    .map((k) => LIBELLES[k])
    .filter(Boolean);
  if (capture === "gardee") out.push("capture");
  if (capture === "retiree") out.push("capture retirée");
  return out;
}
