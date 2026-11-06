import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import type { Changement } from "../../core/interaction.js";
import { annulerUnite, type Bilan, clore, lireJeton, verifierUnite } from "../../kairo/annulation.js";
import { assertWriteAccess } from "../../kairo/ecritures.js";
import { confirmer, uuidArg } from "./_ecriture.js";

const BILAN = z.object({
  objet: z.string().describe("Ce que l'écriture avait touché (« Entreprise — Intitulé », une fiche…)."),
  issue: z
    .enum(["annulee", "deja_defaite", "a_bouge", "erreur", "a_annuler"])
    .describe(
      "annulee = remis comme avant ; deja_defaite = rien à refaire ; a_bouge = modifié depuis, laissé tel quel ; " +
        "erreur = pas pu être remis ; a_annuler = aperçu (rien fait).",
    ),
  raison: z.string().nullable(),
});

export default defineTool({
  name: "annuler",
  title: "Annuler une écriture de Kairo",
  description:
    "Défait EXACTEMENT ce qu'une écriture précédente de Kairo a fait (changer_etape, ajouter_wishlist, retirer_du_pipeline, " +
    "ajouter_offre…), à partir du `jeton` qu'elle a rendu (champ `annulation`), pendant 7 jours. Ne touche à rien d'autre ; " +
    "une ligne modifiée depuis (dans l'app ou ailleurs) est laissée telle quelle et signalée. Demande d'abord la " +
    "confirmation de la personne. Rejouer une annulation déjà faite ne change rien.",
  input: z.object({
    jeton: uuidArg("jeton").describe("Le `jeton` rendu par l'écriture à annuler (champ `annulation.jeton`)."),
  }),
  output: z.object({
    statut: z
      .enum(["annulee", "partielle", "rien_a_faire", "deja_annulee", "expiree", "inconnu", "refusee"])
      .describe("refusee = la personne n'a pas confirmé : rien n'a été écrit."),
    outil: z.string().nullable().describe("L'écriture annulée."),
    unites: z.array(BILAN),
    message: z.string(),
  }),
  // Remet des lignes comme avant (et en retire) : destructif ; rejouer ne change plus rien.
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, { jeton }) {
    const row = await lireJeton(ctx.db, jeton);
    if (!row) {
      return {
        statut: "inconnu" as const,
        outil: null,
        unites: [],
        message: "Aucune écriture à annuler sous ce jeton pour ton compte.",
      };
    }
    const lignes = (bilans: { objet: string; issue: Bilan["issue"] | "a_annuler"; raison: string | null }[]) =>
      bilans.map((b) => ({ objet: b.objet, issue: b.issue, raison: b.raison }));
    if (row.undone_at) {
      return {
        statut: "deja_annulee" as const,
        outil: row.tool,
        unites: [],
        message: `Déjà annulée le ${row.undone_at.slice(0, 10)} : rien n'a changé.`,
      };
    }
    if (Date.parse(row.expires_at) < ctx.clock.now().getTime()) {
      return {
        statut: "expiree" as const,
        outil: row.tool,
        unites: [],
        message: "Plus de 7 jours : cette écriture ne s'annule plus par Kairo. Défais-la dans l'app.",
      };
    }

    // Lectures seulement jusqu'à la confirmation : ce que l'annulation ferait, unité par unité.
    const prevues = [];
    for (const u of row.units) prevues.push({ u, check: await verifierUnite(ctx.db, u) });
    const aFaire = prevues.filter((p) => p.check.issue === "pret");
    if (aFaire.length === 0) {
      return {
        statut: "rien_a_faire" as const,
        outil: row.tool,
        unites: lignes(
          prevues.map((p) => ({
            objet: p.u.objet,
            issue: p.check.issue === "a_bouge" ? ("a_bouge" as const) : ("deja_defaite" as const),
            raison: p.check.raison,
          })),
        ),
        message: "Rien à annuler : tout a déjà été défait, ou modifié depuis (laissé tel quel).",
      };
    }
    await assertWriteAccess(ctx.db);

    const apercu: Changement[] = prevues.map((p) =>
      p.check.issue === "pret"
        ? { objet: p.u.objet, avant: p.u.etat, apres: p.u.retour }
        : { objet: p.u.objet, avant: p.u.etat, apres: p.check.issue === "a_bouge" ? `inchangé (${p.check.raison})` : "déjà défait" },
    );
    const n = aFaire.length;
    const decision = await confirmer(
      ctx,
      `Annuler ${row.tool} (${n} élément${n > 1 ? "s" : ""} remis comme avant) ?\n${apercu.map((c) => `- ${c.objet} : ${c.avant ?? "—"} → ${c.apres ?? "—"}`).join("\n")}`,
      apercu,
    );
    if (decision === "refuse") {
      return {
        statut: "refusee" as const,
        outil: row.tool,
        unites: lignes(prevues.map((p) => ({ objet: p.u.objet, issue: "a_annuler" as const, raison: null }))),
        message: "Rien n'a été annulé.",
      };
    }

    const bilans: Bilan[] = [];
    for (const u of row.units) bilans.push(await annulerUnite(ctx.db, u));
    await clore(ctx.db, row.id, bilans, ctx.clock.now().toISOString());
    const faites = bilans.filter((b) => b.issue === "annulee").length;
    const restes = bilans.filter((b) => b.issue === "a_bouge" || b.issue === "erreur").length;
    ctx.log.info("annulation", { outil: row.tool, annulees: faites, restes });
    const statut = faites === 0 ? ("rien_a_faire" as const) : restes > 0 ? ("partielle" as const) : ("annulee" as const);
    return {
      statut,
      outil: row.tool,
      unites: lignes(bilans),
      message:
        statut === "annulee"
          ? "Annulé : tout est remis comme avant."
          : statut === "partielle"
            ? `Annulé en partie : ${faites} remis comme avant, ${restes} laissé${restes > 1 ? "s" : ""} tel${restes > 1 ? "s" : ""} quel${restes > 1 ? "s" : ""} (modifié depuis).`
            : "Rien n'a pu être annulé : tout a été modifié depuis (laissé tel quel).",
    };
  },

  render(out) {
    const detail = out.unites.map((u) => `- ${u.objet} : ${u.issue}${u.raison ? ` (${u.raison})` : ""}`);
    return [out.message, ...detail].join("\n");
  },
});
