import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, candidatureById } from "../../kairo/ecritures.js";
import {
  affiliationsOf,
  brouillon,
  contactLabel,
  contactRef,
  lienFr,
  lire,
  ORG_KINDS,
  orgNameKey,
  parisDay,
  personOf,
  RELATION_KINDS,
  readReseau,
  saveDraft,
} from "../../kairo/reseau-ecriture.js";
import { inline } from "../../kairo/tiers.js";
import { uuidArg } from "./_ecriture.js";
import {
  apercuReseau,
  changementOf,
  changementPhrase,
  changementSchema,
  confirmerReseau,
  contactRefSchema,
  LIEN_PROUVE,
  NOTE_DECIDE,
  note,
  orgSaisie,
  RIEN_ENVOYE,
  refuseIllisible,
  withEnds,
} from "./_reseau.js";

const period = orgSaisie.shape.debut;

export default defineTool({
  name: "lier_contact",
  title: "Lier un contact à une organisation",
  description:
    "Rattache un contact du Réseau à une organisation (employeur, école, club) ou à l'entreprise d'une candidature (`candidature_id`, " +
    "rendue par `suivi`), comme la Capture de l'app sur une fiche existante : le type de lien (y travaille, stage, y a travaillé, y connaît " +
    "quelqu'un) seulement avec la preuve de l'app ; un lien « à préciser » déjà enregistré est précisé (jamais un second lien) ; " +
    "« y a travaillé » sur un poste actuel le requalifie. L'organisation est retrouvée par son nom exact ou un alias que la personne a " +
    "posé (jamais par ressemblance), sinon créée. NOUVEAU poste annoncé : ses autres postes actuels sont PROPOSÉS terminés, chacun par " +
    `une case que la personne coche ou non (jamais appliqué sans elle). Demande la confirmation. ${LIEN_PROUVE} ${NOTE_DECIDE} ${RIEN_ENVOYE}`,
  input: z.object({
    contact_id: uuidArg("contact_id").describe("Le contact (rendu par `contacts`)."),
    note,
    organisation: z.string().trim().min(1).max(120).optional().describe("Le nom de l'organisation tel qu'écrit dans la note."),
    candidature_id: uuidArg("candidature_id")
      .optional()
      .describe("Ou : la candidature dont l'entreprise est l'organisation (rendue par `suivi`)."),
    type: z.enum(ORG_KINDS).optional().describe("entreprise (défaut), école, club, event."),
    lien: z
      .enum(RELATION_KINDS)
      .optional()
      .describe(
        "current = y travaille / y étudie ; intern = stage ; past = y a travaillé ou étudié ; knows_someone = y connaît quelqu'un. Seulement avec `citation`.",
      ),
    citation: z
      .string()
      .trim()
      .min(1)
      .max(400)
      .optional()
      .describe("L'extrait EXACT de `note` qui dit ce lien, nom de l'organisation compris."),
    role: z.string().trim().min(1).max(120).optional().describe("Son poste dans cette organisation, s'il est écrit."),
    debut: period,
    fin: orgSaisie.shape.fin,
    nouveau_poste: z.boolean().optional().describe("true seulement si la note annonce un NOUVEAU poste ici (« vient de rejoindre »)."),
  }),
  output: z.object({
    statut: z
      .enum(["lie", "deja_lie", "refusee"])
      .describe("deja_lie = la fiche dit déjà ce lien : rien d'écrit ; refusee = rien d'écrit."),
    contact: contactRefSchema,
    changements: z.array(changementSchema),
    a_preciser: z.boolean().describe("true : le lien est enregistré sans type (tes mots ne le disent pas), à préciser plus tard."),
    ecartes: z.array(z.string()),
    annulation: annulationRef,
    message: z.string(),
  }),
  // Une requalification remplace le type d'un lien (« y travaille » → « y a travaillé ») : destructif au sens de la spec.
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    if (Boolean(input.organisation) === Boolean(input.candidature_id)) {
      throw new KairoError("entree_invalide", "Donne soit `organisation`, soit `candidature_id` (l'un des deux).");
    }
    const r = await readReseau(ctx.db);
    if (!r) refuseIllisible();
    const p = personOf(r, input.contact_id);
    const today = parisDay(ctx.clock.now());

    // ---- l'organisation : celle écrite par la personne, ou l'entreprise de la candidature (donnée de Kairo, pas du modèle)
    let orgName = input.organisation ?? "";
    let fromKairo = false;
    if (input.candidature_id) {
      const app = await candidatureById(ctx.db, input.candidature_id);
      if (!app?.opportunity) throw new KairoError("introuvable", "Candidature introuvable pour ce compte.");
      orgName = app.opportunity.company;
      fromKairo = true;
    }
    const l = lire(
      r,
      {
        note: input.note,
        echange: false,
        organisations: [
          {
            nom: orgName,
            type: input.type,
            lien: input.lien,
            citation: input.citation,
            role: input.role,
            debut: input.debut,
            fin: input.fin,
            nouveau_poste: input.nouveau_poste,
          },
        ],
      },
      p,
      fromKairo ? [orgName] : [],
    );
    const org = l.ex.organizations[0];
    if (!org) {
      throw new KairoError(
        "entree_invalide",
        `« ${inline(orgName, 120)} » n'est pas dans les mots de la personne : redis-le avec le nom de l'organisation (Kairo n'écrit que ce qui y est).`,
      );
    }
    const draft = brouillon(r, l, input.note, today);
    const linked = affiliationsOf(r, p.id).filter((a) => orgNameKey(a.orgName) === orgNameKey(org.name));
    if (draft.changes.length === 0) {
      const now = linked.map((a) => lienFr(a.relation)).join(", ");
      return {
        statut: "deja_lie" as const,
        contact: contactRef(r, p.id),
        changements: [],
        a_preciser: false,
        ecartes: l.ecartes,
        annulation: null,
        message: `${contactLabel(r, p)} est déjà lié·e à ${inline(org.name, 120)} (${now || "lien enregistré"}) : rien n'a été écrit.${
          org.relation === null && linked.some((a) => a.relation === null)
            ? " Le lien reste « à préciser » tant que tes mots ne le disent pas (citation)."
            : ""
        }${l.ecartes.length ? ` Non repris : ${l.ecartes.join(" ; ")}.` : ""}`,
      };
    }

    await assertWriteAccess(ctx.db);
    const ends = draft.changes.filter((c) => c.type === "end");
    const others = draft.changes.filter((c) => c.type !== "end");
    const question = [
      `Sur la fiche de ${contactLabel(r, p)} : ${others.map(changementPhrase).join(" ; ")} ?`,
      ends.length
        ? `Nouveau poste annoncé : coche chaque poste à terminer (${ends.map((e) => inline(e.orgName, 80)).join(", ")}) — décoché, il reste.`
        : "",
      "Ta note s'ajoute à sa fiche, datée d'aujourd'hui.",
      l.ecartes.length ? `Non repris : ${l.ecartes.join(" ; ")}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
    const who = contactLabel(r, p);
    const decision = await confirmerReseau(ctx, question, ends, apercuReseau(who, true, [], draft.changes));
    if (!decision.ok) {
      return {
        statut: "refusee" as const,
        contact: contactRef(r, p.id),
        changements: [],
        a_preciser: false,
        ecartes: l.ecartes,
        annulation: null,
        message: "Tu n'as pas confirmé : la fiche est inchangée.",
      };
    }
    const final = withEnds(draft, decision.terminer);
    const journal = new Journal();
    await saveDraft(
      ctx.db,
      ctx.user.userId,
      final,
      today,
      undefined,
      journal.unite(`${who} — ${inline(org.name, 120)}`, "lié·e", "liens d'avant"),
    );
    const annulation = await enregistrer(ctx, "lier_contact", journal);
    const changements = final.changes.map(changementOf);
    const unset = final.changes.some((c) => c.type === "add" && c.relation === null);
    ctx.log.info("écriture", {
      action: "lier_contact",
      changes: final.changes.filter((c) => c.include).length,
      proposed_ends: ends.length,
      unset,
    });
    const after = (await readReseau(ctx.db)) ?? r;
    return {
      statut: "lie" as const,
      contact: contactRef(after, p.id),
      changements,
      a_preciser: unset,
      ecartes: l.ecartes,
      annulation,
      message: [
        `Fiche de ${contactLabel(after, personOf(after, p.id))} : ${changements
          .map((c) =>
            c.applique ? `${c.organisation} — ${c.avant ? `${c.avant} → ` : ""}${c.apres}` : `${c.organisation} — gardé (${c.avant})`,
          )
          .join(" ; ")}.`,
        unset ? "Le lien est « à préciser » : tes mots ne disent pas lequel (il se précise dans la fiche, ou ici avec une citation)." : "",
        l.ecartes.length ? `Non repris : ${l.ecartes.join(" ; ")}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    };
  },

  render(out) {
    return `${out.message} · contact ${out.contact.id}${annulationTexte(out.annulation)}`;
  },
});
