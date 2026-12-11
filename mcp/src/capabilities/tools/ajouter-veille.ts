import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { type AnnulationRef, annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, stableUuid, writeError } from "../../kairo/ecritures.js";
import { trainingDay } from "../../kairo/entrainement.js";
import { PAS_ENCORE } from "../../kairo/lecture.js";
import { inline } from "../../kairo/tiers.js";
import { cleanSkills, cleanSourceUrl, colonneAbsente } from "../../kairo/veille.js";
import { depositImage, IMAGE_BASE64_MAX, type Image, imagePath } from "../../kairo/veille-capture.js";
import { CIBLE_INPUT, COMPETENCES, captureDe, cibleDe, FICHE_SORTIE, ficheSortie, imageDe, resumeCible } from "./_veille.js";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export default defineTool({
  name: "ajouter_veille",
  title: "Ajouter une fiche de veille",
  description:
    "Enregistre une fiche de veille privée dans le compte Kairo (Leviers › Veille compétences) à partir d'un post (LinkedIn le " +
    "plus souvent) ou d'une roadmap, tels que tu les résumes : Kairo n'ouvre jamais l'adresse du post ; seule une capture donnée " +
    "par `image_url` est téléchargée (lecture seule) depuis ce site public. Rien n'est publié ni envoyé. Simple post : " +
    "un résumé court dans tes mots (≤ 600 caractères) et les compétences et outils QUE LE POST CITE (jamais déduits ni ajoutés), " +
    "avec son auteur, son adresse et sa date quand on les connaît. Cible de compétences (« ce que je viserais pour devenir " +
    "<rôle> ») : ajoute `role`, et selon ce que dit le post `priorites` (indispensable / utile / bonus), `projets` à faire, " +
    "`sources` citées (titre, adresse, auteur), `notes`, et la capture du post (`image_url` d'une image publique, ou " +
    "`image_base64`). Écrit sans demander de confirmation (fiche privée du compte, rien d'autre ne change) et s'annule 7 jours " +
    "par `annuler`. Un post déjà gardé (même adresse) n'est pas ajouté deux fois : pour le compléter, `modifier_veille`.",
  input: z.object({
    resume: z.string().trim().min(10).max(600).describe("Ce que dit le post, en une à trois phrases, dans tes mots."),
    competences: COMPETENCES.describe(
      "Compétences et outils cités par le post, tels qu'il les nomme (« Python », « RAG », « Kubernetes »). Tableau, ou texte " +
        "(une par ligne ou séparées par des virgules).",
    ),
    auteur: z.string().trim().min(1).max(200).optional().describe("L'auteur du post."),
    lien: z.string().trim().url().max(2000).optional().describe("Adresse du post (https)."),
    date_post: z.string().trim().regex(DAY, "AAAA-MM-JJ").optional().describe("Jour du post, s'il est connu (AAAA-MM-JJ)."),
    ...CIBLE_INPUT,
    image_url: z
      .string()
      .trim()
      .url()
      .max(2000)
      .optional()
      .describe("Adresse https publique de la capture ou de l'image du post (PNG, JPEG ou WebP, 4 Mo au plus)."),
    image_base64: z
      .string()
      .max(IMAGE_BASE64_MAX)
      .optional()
      .describe("La capture du post encodée en base64 (préfixe « data:image/png;base64, » admis), si tu as ses octets. 4 Mo au plus."),
  }),
  output: z.object({
    statut: z
      .enum(["ajoutee", "deja_la"])
      .describe("deja_la = ce post est déjà gardé : rien d'écrit (`modifier_veille` pour le compléter)."),
    fiche: FICHE_SORTIE,
    capture: z
      .object({ statut: z.enum(["gardee", "aucune", "refusee"]), raison: z.string().nullable() })
      .describe("refusee = la fiche est gardée SANS la capture, pour la raison donnée."),
    annulation: annulationRef,
    message: z.string(),
  }),
  // Monde ouvert : `image_url` fait télécharger l'image par le serveur sur un site tiers (`fetchImage`).
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  solo:
    "garder un post dans sa veille ne touche qu'une fiche privée du compte, sans effet ailleurs, à la demande de la personne ; " +
    "la fiche s'annule 7 jours par `annuler`.",

  async run(ctx, input) {
    const skills = cleanSkills(input.competences);
    if (skills.length === 0) throw new KairoError("entree_invalide", "Indique au moins une compétence citée par le post.");
    if (input.image_url && input.image_base64)
      throw new KairoError("entree_invalide", "Donne la capture une seule fois : image_url OU image_base64.");
    let url: string | null = null;
    if (input.lien) {
      url = cleanSourceUrl(input.lien);
      if (!url) throw new KairoError("entree_invalide", "L'adresse du post doit commencer par https://.");
    }
    const resume = input.resume.replace(/\s+/g, " ").trim();
    const cible = cibleDe(input, skills);

    if (url) {
      const { data, error } = await ctx.db.from("skill_post").select("id").eq("source_url", url).limit(1);
      if (error) {
        if (error.code === "PGRST205" || error.code === "42P01") throw new KairoError("indisponible", PAS_ENCORE("La veille compétences"));
        throw writeError(error);
      }
      const found = (data ?? []) as { id: string }[];
      if (found.length) {
        return {
          statut: "deja_la" as const,
          fiche: { id: found[0].id, resume: inline(resume, 600), competences: skills, role: cible.role, capture: false },
          capture: { statut: "aucune" as const, raison: null },
          annulation: null as AnnulationRef,
          message: "Ce post est déjà dans ta veille : rien n'a été ajouté. Pour le compléter : `modifier_veille`.",
        };
      }
    }
    await assertWriteAccess(ctx.db);
    // La capture se lit AVANT d'écrire : base64 invalide → rien d'écrit ; adresse injoignable → fiche sans capture.
    const capture = await captureDe(ctx, input);
    const image: Image | null = capture.image;

    const id = stableUuid(ctx.user.userId, "ajouter_veille", url ?? resume);
    const row: Record<string, unknown> = {
      id,
      summary: resume,
      skills: cible.skills,
      author: input.auteur ?? null,
      source_url: url,
      posted_on: input.date_post ?? null,
      // Le jour de Lausanne, pas celui (UTC) de la base.
      saved_on: trainingDay(ctx.clock.now()),
      origin: "mcp",
      ...cible.colonnes,
      ...(image ? imageDe(imagePath(ctx.user.userId, id, image.mime), image) : {}),
    };
    const ins = await ctx.db.from("skill_post").insert(row).select("id").single();
    if (ins.error) {
      if (ins.error.code === "23505") {
        return {
          statut: "deja_la" as const,
          fiche: { id, resume: inline(resume, 600), competences: skills, role: cible.role, capture: false },
          capture: { statut: "aucune" as const, raison: null },
          annulation: null as AnnulationRef,
          message: "Ce post est déjà dans ta veille : rien n'a été ajouté. Pour le compléter : `modifier_veille`.",
        };
      }
      if (colonneAbsente(ins.error) && Object.keys(cible.colonnes).length + (image ? 1 : 0) > 0) {
        throw new KairoError(
          "indisponible",
          "Les cibles de compétences (rôle, projets, capture) ne sont pas encore ouvertes sur ton compte.",
        );
      }
      if (/skill_post_cap/.test(ins.error.message ?? ""))
        throw new KairoError("quota_depasse", "2 000 fiches de veille au plus par compte.");
      throw writeError(ins.error);
    }
    let captureOut = capture.sortie;
    if (image) {
      try {
        await depositImage(ctx.db, id, image);
      } catch (e) {
        // La fiche est écrite : la capture seule manque. On le dit, la fiche reste.
        await ctx.db.from("skill_post").update({ image_path: null, image_mime: null, image_bytes: null, image_sha256: null }).eq("id", id);
        Object.assign(row, { image_path: null, image_mime: null, image_bytes: null, image_sha256: null });
        captureOut = { statut: "refusee", raison: e instanceof KairoError ? e.message : "La capture n'a pas pu être déposée." };
      }
    }
    const journal = new Journal();
    // Gardée par ce qui a été écrit : un changement fait depuis (un projet coché dans l'app) la protège.
    journal.unite(`Fiche de veille « ${inline(cible.role ?? resume, 100)} »`, "gardée", "retirée").ajout("skill_post", id, { ecrit: row });
    const annulation = await enregistrer(ctx, "ajouter_veille", journal);
    ctx.log.info("écriture", {
      action: "ajouter_veille",
      competences: skills.length,
      cible: Boolean(cible.role),
      capture: captureOut.statut,
    });
    const fiche = ficheSortie(id, resume, cible.skills, cible.role, captureOut.statut === "gardee");
    return {
      statut: "ajoutee" as const,
      fiche,
      capture: captureOut,
      annulation,
      message: resumeCible("Fiche gardée dans ta veille", fiche, cible, captureOut),
    };
  },

  render(out) {
    return `${out.message}${annulationTexte(out.annulation)}`;
  },
});
