import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess } from "../../kairo/ecritures.js";
import {
  brouillon,
  contactLabel,
  contactRef,
  type Lecture,
  linkedinSaid,
  lire,
  type PersonRow,
  parisDay,
  RAISON_FR,
  type Raison,
  type Reseau,
  readReseau,
  type Saisie,
  sameContact,
  saveDraft,
} from "../../kairo/reseau-ecriture.js";
import { inline } from "../../kairo/tiers.js";
import { uuidArg } from "./_ecriture.js";
import {
  apercuReseau,
  champsFiche,
  changementOf,
  changementPhrase,
  changementSchema,
  confirmerReseau,
  contactRefSchema,
  ficheEcrite,
  LIEN_PROUVE,
  NOTE_DECIDE,
  note,
  orgSaisie,
  RIEN_ENVOYE,
  refuseIllisible,
  tieEcart,
  withEnds,
} from "./_reseau.js";

const NOUVELLE = "Une autre personne : créer une nouvelle fiche";

export default defineTool({
  name: "ajouter_contact",
  title: "Ajouter un contact au Réseau",
  description:
    "Ajoute une personne au Réseau Kairo de la personne, comme la Capture de l'app : nom (ou descripteur), poste, ville, comment " +
    "vous vous connaissez, ses organisations avec le type de lien, et — seulement si la personne les donne — e-mail, téléphone, " +
    "profil LinkedIn. Même personne déjà dans le Réseau (même profil LinkedIn, même e-mail, ou même nom et même organisation) : " +
    "aucune seconde fiche, Kairo propose de compléter la sienne (champs vides seulement). Même nom seul : la personne choisit " +
    `(ne choisis jamais à sa place). Demande la confirmation avant d'écrire. ${NOTE_DECIDE} ${LIEN_PROUVE} ${RIEN_ENVOYE}`,
  input: z.object({
    note,
    resume: z
      .string()
      .trim()
      .min(1)
      .max(2000)
      .optional()
      .describe(
        "Recommandé : ce que la note dit de la personne, en 1 à 3 phrases propres (fautes corrigées, qui fait quoi gardé), sans la demande " +
          "(« ajoute… ») ni coordonnée. Rien d'ajouté. Absent : la note telle quelle (comme la Capture).",
      ),
    ...champsFiche,
    echange: z
      .boolean()
      .optional()
      .describe(
        "true seulement si la note raconte un échange réel AUJOURD'HUI (rencontre, appel, message) : date de rencontre et dernier contact.",
      ),
    organisations: z.array(orgSaisie).max(8).optional().describe("Ses organisations (employeur, école, club, événement)."),
    contact_id: uuidArg("contact_id")
      .optional()
      .describe("Seulement la réponse de la personne à « est-ce la même personne ? » : la fiche qu'elle a désignée, à compléter."),
    nouvelle_fiche: z
      .boolean()
      .optional()
      .describe("Seulement la réponse de la personne à « est-ce la même personne ? » : true = une autre personne, nouvelle fiche."),
  }),
  output: z.object({
    statut: z
      .enum(["ajoute", "complete", "refusee"])
      .describe(
        "complete = la personne était déjà dans le Réseau : sa fiche a été complétée, aucune seconde fiche ; refusee = rien d'écrit.",
      ),
    contact: contactRefSchema.nullable(),
    doublon: z.object({ raison: z.string() }).nullable().describe("Pourquoi la fiche existante a été reconnue."),
    ecrit: z.array(z.string()).describe("Ce qui a été écrit sur la fiche (libellés, jamais une coordonnée)."),
    liens: z.array(changementSchema),
    ecartes: z.array(z.string()).describe("Transmis mais non repris, et pourquoi (absent des mots de la personne, déjà dit…)."),
    annulation: annulationRef,
    message: z.string(),
  }),
  // Ajout seulement : rien n'est remplacé (une fiche existante n'est complétée que là où elle est vide).
  // Rejouer la même demande ne crée pas de seconde fiche (le doublon est reconnu), mais peut repasser par la question.
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },

  async run(ctx, input) {
    const r = await readReseau(ctx.db);
    if (!r) refuseIllisible();
    const today = parisDay(ctx.clock.now());
    const s: Saisie = input;
    const fresh = lire(r, s);
    const linkedin = linkedinSaid(input.note, input.linkedin);
    const ecartesCommuns = input.linkedin && !linkedin ? ["profil LinkedIn (son identifiant n'est pas dans tes mots)"] : [];
    const tie = input.pour_toi ? { kind: input.pour_toi, label: input.pour_toi_mots ?? null } : null;
    const name = [fresh.ex.firstName, fresh.ex.lastName].filter(Boolean).join(" ") || fresh.ex.descriptor || "";
    await assertWriteAccess(ctx.db);

    // ---- déjà dans le Réseau ? identité stricte (un seul candidat) ; sinon la personne choisit
    const { strict, homonymes } = sameContactOf(r, fresh, name, linkedin);
    let existing: PersonRow | null = null;
    let raison: Raison | null = null;
    if (strict.length === 1) {
      existing = strict[0].person;
      raison = strict[0].raison;
    } else if (strict.length + homonymes.length > 0) {
      const options = [...strict.map((x) => x.person), ...homonymes];
      const labels = unique(options.map((p) => `C'est ${contactLabel(r, p)} : compléter sa fiche`));
      // Client sans élicitation : la réponse de la personne revient en argument (une des fiches proposées, ou une nouvelle).
      const wanted = input.contact_id?.toLowerCase();
      const named = wanted ? options.find((p) => p.id === wanted) : undefined;
      if (input.contact_id && !named) {
        throw new KairoError(
          "entree_invalide",
          "Ce contact n'est pas une des fiches proposées : rappelle sans `contact_id` pour revoir le choix.",
        );
      }
      if (named) {
        existing = named;
        raison = strict.find((x) => x.person === named)?.raison ?? "meme_nom";
      } else if (!input.nouvelle_fiche) {
        const choice = await ctx.input.elicit("fiche", {
          message: `Ton Réseau a déjà ${options.length > 1 ? "des fiches qui pourraient être" : "une fiche qui pourrait être"} « ${inline(name, 120)} ». Est-ce la même personne ? Kairo ne choisit jamais à ta place.`,
          schema: z.object({
            fiche: z.enum([...labels, NOUVELLE] as unknown as [string, ...string[]]).describe("La fiche de cette personne."),
          }),
          choix: [
            ...options.map((p, i) => ({ libelle: labels[i] ?? contactLabel(r, p), arguments: { contact_id: p.id } })),
            { libelle: NOUVELLE, arguments: { nouvelle_fiche: true } },
          ],
        });
        if (choice.action !== "accept") return refused(fresh.ecartes);
        const i = labels.indexOf(choice.content.fiche);
        if (i >= 0) {
          existing = options[i] ?? null;
          raison = strict.find((x) => x.person === existing)?.raison ?? "meme_nom";
        }
      }
    }

    // ---- le brouillon de la Capture (nouvelle fiche, ou fiche existante complétée)
    const l = existing ? lire(r, s, existing) : fresh;
    const draft = brouillon(r, l, input.note, today);
    const ecartes = [...l.ecartes, ...ecartesCommuns, ...[tieEcart(existing, input.pour_toi)].filter((x): x is string => x !== null)];
    const extras = { linkedin, tie: existing?.tie_kind ? null : tie };
    const ecrit = ficheEcrite(draft, existing, extras);
    const ends = draft.changes.filter((c) => c.type === "end");
    const others = draft.changes.filter((c) => c.type !== "end");
    const who = existing ? contactLabel(r, existing) : inline(name, 120);
    const question = [
      existing
        ? `${who} est déjà dans ton Réseau (${RAISON_FR[raison ?? "meme_nom"]}) : compléter sa fiche au lieu d'en créer une seconde ? Rien de ce qu'elle porte n'est remplacé.`
        : `Ajouter « ${who} » à ton Réseau ?`,
      ecrit.length ? `Écrit : ${ecrit.join(" · ")}.` : existing ? "Aucun champ vide à compléter." : "",
      others.length ? `Liens : ${others.map(changementPhrase).join(" ; ")}.` : "",
      ends.length
        ? `Nouveau poste annoncé : coche les postes à terminer (${ends.map((e) => e.orgName).join(", ")}) — sinon ils restent.`
        : "",
      existing ? "Ta note s'ajoute à sa fiche, datée d'aujourd'hui." : "Ta note est gardée sur sa fiche, datée d'aujourd'hui.",
      ecartes.length ? `Non repris : ${ecartes.join(" ; ")}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
    const decision = await confirmerReseau(ctx, question, ends, apercuReseau(who, existing !== null, ecrit, draft.changes));
    if (!decision.ok) return refused(ecartes);

    const final = withEnds(draft, decision.terminer);
    const journal = new Journal();
    const unite = journal.unite(
      who,
      existing ? "fiche complétée" : "ajouté·e au Réseau",
      existing ? "fiche d'avant" : "retiré·e du Réseau",
    );
    const saved = await saveDraft(ctx.db, ctx.user.userId, final, today, extras, unite);
    const annulation = await enregistrer(ctx, "ajouter_contact", journal);
    ctx.log.info("écriture", {
      action: "ajouter_contact",
      mode: final.mode,
      links: final.changes.filter((c) => c.include).length,
      unset: final.changes.filter((c) => c.include && c.type === "add" && c.relation === null).length,
    });
    const after = await readReseau(ctx.db);
    const contact = after ? contactRef(after, saved.id) : null;
    const liens = final.changes.map(changementOf);
    const unset = final.changes.some((c) => c.include && c.type === "add" && c.relation === null);
    const message = [
      existing
        ? `${who} était déjà dans ton Réseau (${RAISON_FR[raison ?? "meme_nom"]}) : sa fiche est complétée, aucune seconde fiche.`
        : `« ${inline(name || (contact?.nom ?? ""), 120)} » est ajouté·e à ton Réseau.`,
      ecrit.length ? `Écrit : ${ecrit.join(" · ")}.` : "",
      liens.length ? `Liens : ${liens.map((x) => `${x.organisation} — ${x.applique ? x.apres : `${x.avant} (gardé)`}`).join(" ; ")}.` : "",
      unset ? "Un lien « à préciser » se précise dans la fiche, ou avec `lier_contact` quand la personne dit le lien." : "",
      ecartes.length ? `Non repris : ${ecartes.join(" ; ")}.` : "",
      "Kairo n'a contacté personne.",
    ];
    return {
      statut: existing ? ("complete" as const) : ("ajoute" as const),
      contact,
      doublon: existing ? { raison: RAISON_FR[raison ?? "meme_nom"] } : null,
      ecrit,
      liens,
      ecartes,
      annulation,
      message: message.filter(Boolean).join(" "),
    };
  },

  render(out) {
    return `${out.contact ? `${out.message} · contact ${out.contact.id}` : out.message}${annulationTexte(out.annulation)}`;
  },
});

function sameContactOf(r: Reseau, l: Lecture, name: string, linkedin: string | null) {
  return sameContact(r, {
    name,
    nameKnown: Boolean(l.ex.firstName),
    email: l.ex.email,
    linkedin,
    orgs: l.ex.organizations.map((o) => o.name),
  });
}

function unique(labels: string[]): string[] {
  const seen = new Map<string, number>();
  return labels.map((x) => {
    const n = (seen.get(x) ?? 0) + 1;
    seen.set(x, n);
    return n === 1 ? x : `${x} (n° ${n})`;
  });
}

function refused(ecartes: string[]) {
  return {
    statut: "refusee" as const,
    contact: null,
    doublon: null,
    ecrit: [],
    liens: [],
    ecartes,
    annulation: null,
    message: "Tu n'as pas confirmé : rien n'a été écrit dans ton Réseau.",
  };
}
