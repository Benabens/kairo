import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { offersLabel, readDemand, readDemandOffers, roleRule, whyNext } from "../../kairo/demande.js";
import { KIND_LABELS, type KindValue } from "../../kairo/labels.js";
import { PAS_ENCORE } from "../../kairo/lecture.js";
import { inline } from "../../kairo/tiers.js";
import { readPosts, type SkillPost } from "../../kairo/veille.js";
import { uuidArg } from "./_ecriture.js";
import { NIVEAU_DE, NIVEAUX } from "./_veille.js";

const APP_URL = "https://app.kairocareer.app/leviers/veille";
const PAS_ENCORE_242 = PAS_ENCORE("Les compétences demandées par les offres");

const niveau = z.enum(NIVEAUX).nullable();
/** Forme d'une clé du dictionnaire des compétences (242), comme `demandOffersAction`. */
const SKILL_KEY = /^[a-z0-9][a-z0-9+#.-]{0,39}$/;

export default defineTool({
  name: "competences_demandees",
  title: "Compétences demandées",
  description:
    "Pour un rôle visé (« AI Engineer », « Quant Researcher »…) : les compétences que demandent les offres OUVERTES indexées " +
    "dans Kairo dont le titre contient les mots du rôle, chacune avec le nombre d'offres qui la citent (une fois par offre, " +
    "lue dans le texte de l'annonce par un dictionnaire, sans IA), si la personne l'a déjà (Mes compétences ou CV) et la " +
    "priorité que lui donne sa fiche cible ; puis la prochaine compétence à acquérir (la plus demandée qu'elle n'a pas, avec " +
    "son pourquoi chiffré) et les offres concernées (id à passer à `offre`). Donne `fiche` (une cible de " +
    "`veille_competences`) ou `role` ; sans l'un ni l'autre, la seule cible de la personne. `competence` liste les offres " +
    "qui citent cette compétence. Réponds avec ces nombres tels quels : ne les recalcule pas, n'invente pas de pondération.",
  input: z.object({
    fiche: uuidArg("la fiche cible (rendue par `veille_competences`)").optional(),
    role: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .optional()
      .describe("Le rôle visé, tel qu'il s'écrit dans un titre d'offre (ex. « AI Engineer »)."),
    competence: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .optional()
      .describe("Lister les offres qui citent cette compétence (nom ou clé rendue dans `competences`, ex. « PyTorch »)."),
    limite: z.number().int().min(1).max(20).optional().describe("Nombre d'offres listées (défaut 10, les plus récentes)."),
  }),
  output: z.object({
    role: z.string(),
    regle: z.string().nullable(),
    offres: z.number().int(),
    competences: z.array(
      z.object({
        cle: z.string(),
        competence: z.string(),
        offres: z.number().int(),
        priorite_fiche: niveau,
        acquise: z.boolean(),
        acquise_dans: z.enum(["mes_competences", "cv"]).nullable(),
      }),
    ),
    prochaine: z
      .object({
        cle: z.string(),
        competence: z.string(),
        offres: z.number().int(),
        priorite_fiche: niveau,
        pourquoi: z.string(),
        selon: z.enum(["offres", "fiche"]),
      })
      .nullable(),
    offres_listees: z.object({
      competence: z.string().nullable(),
      total: z.number().int(),
      offres: z.array(
        z.object({
          id: z.string(),
          titre: z.string(),
          entreprise: z.string().nullable(),
          lieu: z.string().nullable(),
          type: z.string().nullable(),
          publiee_le: z.string().nullable(),
        }),
      ),
    }),
    page: z.string(),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const { disponible, posts } = await readPosts(ctx.db);
    const cibles = disponible ? posts.filter((p): p is SkillPost & { role: string } => !!p.role) : [];
    let post: (SkillPost & { role: string }) | null = null;
    let role: string;
    if (input.fiche) {
      if (!disponible) throw new KairoError("indisponible", PAS_ENCORE("Les fiches de veille"));
      const found = posts.find((p) => p.id === input.fiche);
      if (!found) throw new KairoError("introuvable", "Cette fiche n'est pas (ou plus) dans ta veille : reprends `veille_competences`.");
      if (!found.role)
        throw new KairoError(
          "entree_invalide",
          "Cette fiche n'a pas de rôle visé : donne `role`, ou choisis une cible de `veille_competences`.",
        );
      post = found as SkillPost & { role: string };
      role = post.role;
    } else if (input.role) {
      role = input.role;
      post = cibles.find((p) => p.role.toLowerCase() === role.toLowerCase()) ?? null;
    } else if (cibles.length === 1) {
      post = cibles[0];
      role = post.role;
    } else if (cibles.length) {
      throw new KairoError(
        "entree_invalide",
        `Plusieurs cibles : ${cibles.map((p) => `« ${inline(p.role, 120)} » (fiche ${p.id})`).join(", ")}. Donne \`fiche\` ou \`role\`.`,
      );
    } else {
      throw new KairoError("entree_invalide", "Donne le rôle visé (`role`, ex. « AI Engineer »), ou crée une cible avec `ajouter_veille`.");
    }

    const lu = await readDemand(ctx.db, role, post?.id ?? null);
    if (!lu.disponible) throw new KairoError("indisponible", PAS_ENCORE_242);
    const d = lu.value;

    let skill: { key: string; label: string } | null = null;
    let listed = null as Awaited<ReturnType<typeof readDemandOffers>> | null;
    if (input.competence) {
      const q = input.competence.toLowerCase();
      skill = d.skills.find((s) => s.key === q || s.label.toLowerCase() === q) ?? null;
      // Hors des 30 plus demandées : une clé du dictionnaire se lit quand même, si des offres la citent.
      if (!skill && d.offers && SKILL_KEY.test(q)) {
        const tried = await readDemandOffers(ctx.db, role, q, input.limite ?? 10);
        if (!tried.disponible) throw new KairoError("indisponible", PAS_ENCORE_242);
        if (tried.value.total) {
          skill = { key: q, label: input.competence };
          listed = tried;
        }
      }
      if (!skill)
        throw new KairoError(
          "entree_invalide",
          `« ${inline(input.competence, 60)} » n'est pas parmi les compétences que demandent ces offres. Celles-ci : ${
            d.skills.map((s) => s.label).join(", ") || "aucune"
          }.`,
        );
    }
    if (!listed && d.offers) listed = await readDemandOffers(ctx.db, role, skill?.key ?? null, input.limite ?? 10);
    if (listed && !listed.disponible) throw new KairoError("indisponible", PAS_ENCORE_242);

    return {
      role: inline(d.role, 120),
      regle: roleRule(d.words.map((w) => inline(w, 60))),
      offres: d.offers,
      competences: d.skills.map((s) => ({
        cle: s.key,
        competence: s.label,
        offres: s.offers,
        priorite_fiche: s.priority ? NIVEAU_DE[s.priority] : null,
        acquise: s.held,
        acquise_dans: d.held[s.key] === "competences" ? ("mes_competences" as const) : d.held[s.key] === "cv" ? ("cv" as const) : null,
      })),
      prochaine: d.next
        ? {
            cle: d.next.key,
            competence: d.next.label,
            offres: d.next.offers,
            priorite_fiche: d.next.priority ? NIVEAU_DE[d.next.priority] : null,
            pourquoi: whyNext(d) ?? "",
            selon: d.next.basis === "fiche" ? ("fiche" as const) : ("offres" as const),
          }
        : null,
      offres_listees: {
        competence: skill?.label ?? null,
        total: listed?.disponible ? listed.value.total : 0,
        offres: listed?.disponible
          ? listed.value.offers.map((o) => ({
              id: o.id,
              titre: inline(o.title, 200),
              entreprise: o.company ? inline(o.company, 120) : null,
              lieu: o.location ? inline(o.location, 120) : null,
              type: o.kind ? (KIND_LABELS[o.kind as KindValue] ?? null) : null,
              publiee_le: o.postedOn,
            }))
          : [],
      },
      page: APP_URL,
    };
  },

  render(out) {
    if (!out.regle)
      return `Le rôle « ${out.role} » n'a aucun mot assez précis pour trouver des offres (années et niveaux ignorés). Donne un rôle comme « AI Engineer ».`;
    const lines = [`${out.regle} : ${offersLabel(out.offres)}.`];
    if (out.prochaine) lines.push(`Prochaine compétence : ${out.prochaine.competence}. ${out.prochaine.pourquoi}`);
    else if (out.competences.length) lines.push("Toutes les compétences que demandent ces offres sont déjà acquises.");
    if (out.competences.length)
      lines.push(
        `Les plus demandées : ${out.competences
          .slice(0, 15)
          .map((c) => `${c.competence} ${c.offres}${c.acquise ? " (acquise)" : ""}${c.priorite_fiche ? ` [${c.priorite_fiche}]` : ""}`)
          .join(" · ")}`,
      );
    if (out.offres_listees.offres.length) {
      const of = out.offres_listees.competence ? ` qui citent ${out.offres_listees.competence}` : "";
      lines.push(`Offres${of} (${out.offres_listees.offres.length} sur ${out.offres_listees.total}, les plus récentes) :`);
      for (const o of out.offres_listees.offres)
        lines.push(
          `- ${o.titre}${o.entreprise ? ` — ${o.entreprise}` : ""}${o.lieu ? ` · ${o.lieu}` : ""}${o.publiee_le ? ` · ${o.publiee_le}` : ""} (id ${o.id})`,
        );
    }
    lines.push(`Dans l'app : ${out.page}`);
    return lines.join("\n");
  },
});
