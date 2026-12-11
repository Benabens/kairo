import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { ADAPTED_BUCKET, adaptedPath, cvRules, headerFor, readJury, readOffer } from "../../kairo/cv.js";
import { assertWriteAccess, writeError } from "../../kairo/ecritures.js";
import { inline } from "../../kairo/tiers.js";
import { requireRead } from "./_cv.js";
import { confirmer, uuidArg } from "./_ecriture.js";

const LINK_SECONDS = 300;
const APP = "https://app.kairocareer.app";

/** Le TYPE de chaque coordonnée de l'en-tête (« e-mail », « téléphone »…), jamais sa valeur. */
function contactKinds(contacts: string[]): string[] {
  const kinds = contacts.map((c) =>
    /@/.test(c)
      ? "e-mail"
      : /linkedin\./i.test(c)
        ? "LinkedIn"
        : /github\./i.test(c)
          ? "GitHub"
          : /^(https?:\/\/|www\.)|\.[a-z]{2,}(\/|$)/i.test(c)
            ? "un lien"
            : (c.match(/\d/g) ?? []).length >= 8
              ? "téléphone"
              : "une ligne de contact",
  );
  return [...new Set(kinds)];
}

export default defineTool({
  name: "pdf_cv_adapte",
  title: "Mon CV : composer le PDF adapté à une offre",
  description:
    "Compose le PDF d'une page du CV adapté à UNE offre, d'après les décisions de la personne (`decider_jury`) — comme « Générer le PDF » " +
    "dans l'app —, le range avec CETTE candidature (à joindre au formulaire à la place du CV) et rend un lien de téléchargement valable 5 minutes. " +
    "Ce qui n'est pas décidé reste tel quel. Le jury sans offre n'a pas de PDF : il s'applique au CV de base (`appliquer_corrections_cv`). " +
    "Par le connecteur web, le PDF se génère dans l'app (le lien de la page est rendu). Demande la confirmation.",
  input: z.object({ offre_id: uuidArg("offre_id").describe("L'offre dont le jury a été décidé.") }),
  output: z.object({
    statut: z.enum(["compose", "refusee", "dans_l_app"]),
    lien: z.string().nullable(),
    expire_dans_s: z.number().int().nullable(),
    message: z.string(),
  }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const offer = await readOffer(ctx.db, input.offre_id);
    const row = await readJury(ctx.db, input.offre_id);
    if (!row || !offer) throw new KairoError("introuvable", "Pas de jury pour cette offre : lance-le avec `lancer_jury`.");
    const a = row.adaptation;
    requireRead(a);
    const page = `${APP}/cv/offre/${input.offre_id}`;
    // Le jeton du connecteur web n'a aucun droit sur le stockage (décision S3) : le PDF se génère dans l'app.
    if (ctx.user.via === "http-bearer") {
      return {
        statut: "dans_l_app" as const,
        lien: null,
        expire_dans_s: null,
        message: `Ouvre ${page} et clique « Générer le PDF » : il tient compte de tes décisions, et se range avec cette candidature.`,
      };
    }
    await assertWriteAccess(ctx.db);
    const label = `${inline(offer.title, 120)} · ${inline(offer.company, 80)}`;
    // L'en-tête est lu AVANT la question (lecture seule) : la personne sait quelles coordonnées seront
    // imprimées, jamais leurs valeurs (phase 9 — sans en-tête enregistré, c'est son profil candidat).
    const header = await headerFor(ctx.db, a);
    if (!header.name.trim())
      throw new KairoError(
        "entree_invalide",
        `L'en-tête du PDF n'a pas de nom : écris-le dans l'app (${page}, en-tête du CV), puis recommence.`,
      );
    const imprime = contactKinds(header.contacts);
    if (
      (await confirmer(
        ctx,
        `Composer le PDF de ton CV adapté à « ${label} » ? Il se range avec cette candidature, à joindre à la place de ton CV. ` +
          `En-tête imprimé : ton nom${imprime.length ? ` et ${imprime.join(", ")}` : ", sans coordonnées"} (à changer dans l'app, ${page}).`,
      )) === "refuse"
    ) {
      return { statut: "refusee" as const, lien: null, expire_dans_s: null, message: "Tu n'as pas confirmé : aucun PDF composé." };
    }
    const rl = await ctx.db.rpc("rate_limit_hit", { p_scope: "cv_pdf" });
    // Base muette : on compose quand même (même règle que l'app, docs/ABUSE-LIMITS.md § 2), mais on le dit au journal.
    if (rl.error && rl.error.code !== "22023") ctx.log.warn("rate_limit.unavailable", { scope: "cv_pdf", code: rl.error.code ?? null });
    const hit = Array.isArray(rl.data) ? (rl.data[0] as { allowed?: boolean } | undefined) : (rl.data as { allowed?: boolean } | null);
    if (hit && hit.allowed === false)
      throw new KairoError("quota_depasse", "Trop de PDF composés en une heure : réessaie un peu plus tard.");
    const version = cvRules.adaptedVersion(a.base, cvRules.effectiveCorrections(a));
    let pdf: Uint8Array;
    try {
      pdf = await cvRules.composePdf(version, header);
    } catch (err) {
      if (err instanceof cvRules.TooLong)
        throw new KairoError(
          "entree_invalide",
          `${err.message} Retire une ligne ou deux (les moins utiles pour cette offre), puis recommence.`,
        );
      throw err;
    }
    const storage = ctx.db.storage.from(ADAPTED_BUCKET);
    const path = adaptedPath(ctx.user.userId, a.id);
    const up = await storage.upload(path, pdf, { contentType: "application/pdf", upsert: true });
    if (up.error)
      throw new KairoError("indisponible", "Le PDF n'a pas pu être rangé : réessaie, ou génère-le dans l'app.", {
        logDetail: up.error.message,
      });
    const mark = await ctx.db
      .from("cv_adaptation")
      .update({ pdf_at: ctx.clock.now().toISOString(), pdf_digest: cvRules.digestOf(version, header) })
      .eq("id", a.id);
    if (mark.error) throw writeError(mark.error);
    const link = await storage.createSignedUrl(path, LINK_SECONDS, { download: true });
    ctx.log.info("écriture", { action: "pdf_cv_adapte", octets: pdf.length });
    return {
      statut: "compose" as const,
      lien: link.data?.signedUrl ?? null,
      expire_dans_s: link.data?.signedUrl ? LINK_SECONDS : null,
      message: `PDF d'une page composé pour « ${label} » : à joindre à cette candidature, à la place de ton CV.${link.data?.signedUrl ? " Lien de téléchargement valable 5 minutes." : ` Télécharge-le depuis ${page}.`}`,
    };
  },

  render(out) {
    return out.lien ? `${out.message}\n${out.lien}` : out.message;
  },
});
