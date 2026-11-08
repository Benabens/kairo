import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess, stableUuid } from "../../kairo/ecritures.js";
import {
  clean,
  cleanText,
  contactLabel,
  contactRef,
  INTERACTION_KINDS,
  INTERACTION_LABELS,
  insertInteraction,
  parisDay,
  personOf,
  readReseau,
} from "../../kairo/reseau-ecriture.js";
import { inline } from "../../kairo/tiers.js";
import { uuidArg } from "./_ecriture.js";
import { confirmerReseau, contactRefSchema, RIEN_ENVOYE, refuseIllisible } from "./_reseau.js";

export default defineTool({
  name: "noter_echange",
  title: "Noter un échange avec un contact",
  description:
    "Note une interaction datée avec un contact du Réseau (message, appel, café ou rencontre, simple note), comme « Interactions » " +
    "dans la fiche de l'app : le dernier contact avance à cette date (jamais en arrière ; une simple note n'en est pas un). Un échange " +
    "passé ou d'aujourd'hui seulement : ce qui est à venir n'est pas un échange. Le contenu = ce que la personne en dit, recopié. " +
    `Demande la confirmation. ${RIEN_ENVOYE}`,
  input: z.object({
    contact_id: uuidArg("contact_id").describe("Le contact (rendu par `contacts`)."),
    type: z
      .enum(INTERACTION_KINDS)
      .describe(
        "message = message / e-mail ; call = appel ; rencontre = café, rendez-vous, rencontre ; note = simple note (ne compte pas comme un contact).",
      ),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "date : AAAA-MM-JJ")
      .optional()
      .describe("Jour de l'échange, AAAA-MM-JJ (« hier » = la veille). Absent : aujourd'hui."),
    titre: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .optional()
      .describe("Titre court (« Café au Rolex »). Absent : le type (« Message »), comme la fiche."),
    contenu: z.string().trim().min(1).max(4000).optional().describe("Ce que la personne en dit, recopié tel quel."),
  }),
  output: z.object({
    statut: z.enum(["note", "deja_note", "refusee"]).describe("deja_note = ce même échange est déjà noté : rien en double."),
    contact: contactRefSchema,
    echange: z.object({ type: z.string(), date: z.string(), titre: z.string() }),
    dernier_contact_le: z.string().nullable(),
    annulation: annulationRef,
    message: z.string(),
  }),
  // Ajout seulement ; la même demande rejouée bute sur un id stable (rien en double).
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const r = await readReseau(ctx.db);
    if (!r) refuseIllisible();
    const p = personOf(r, input.contact_id);
    const today = parisDay(ctx.clock.now());
    const day = input.date ?? today;
    if (Number.isNaN(Date.parse(`${day}T12:00:00Z`))) throw new KairoError("entree_invalide", "date : jour inexistant.");
    if (day > today) {
      throw new KairoError(
        "entree_invalide",
        "Cet échange est à venir : Kairo ne note que ce qui a eu lieu (une échéance se note dans Échéances).",
      );
    }
    const title = clean(input.titre ?? INTERACTION_LABELS[input.type], 160) as string;
    const content = cleanText(input.contenu ?? null, 4000);
    const id = stableUuid("reseau.interaction", ctx.user.userId, p.id, input.type, day, title, content ?? "");
    const label = `${INTERACTION_LABELS[input.type]} du ${day}${title !== INTERACTION_LABELS[input.type] ? ` « ${inline(title, 80)} »` : ""}`;
    const echange = { type: INTERACTION_LABELS[input.type], date: day, titre: inline(title, 160) };

    const already = await ctx.db.schema("reseau").from("interaction").select("id").eq("id", id).maybeSingle();
    if (already.data) {
      return {
        statut: "deja_note" as const,
        contact: contactRef(r, p.id),
        echange,
        dernier_contact_le: p.last_contact_at,
        annulation: null,
        message: `Déjà noté sur la fiche de ${contactLabel(r, p)} : ${label}. Rien n'a été ajouté en double.`,
      };
    }

    await assertWriteAccess(ctx.db);
    const moves = input.type !== "note" && (!p.last_contact_at || p.last_contact_at < day);
    const question = [
      `Noter sur la fiche de ${contactLabel(r, p)} : ${label}${content ? " (avec ton texte)" : ""} ?`,
      moves ? `Le dernier contact passe au ${day}.` : input.type === "note" ? "Une note ne change pas la date du dernier contact." : "",
    ]
      .filter(Boolean)
      .join(" ");
    const decision = await confirmerReseau(
      ctx,
      question,
      [],
      [
        { objet: `Fiche de ${contactLabel(r, p)}`, avant: null, apres: `+ ${label}${content ? " (avec ton texte)" : ""}` },
        ...(moves ? [{ objet: "Dernier contact", avant: p.last_contact_at, apres: day }] : []),
      ],
    );
    if (!decision.ok) {
      return {
        statut: "refusee" as const,
        contact: contactRef(r, p.id),
        echange,
        dernier_contact_le: p.last_contact_at,
        annulation: null,
        message: "Tu n'as pas confirmé : rien n'a été noté.",
      };
    }

    const journal = new Journal();
    const done = await insertInteraction(
      ctx.db,
      ctx.user.userId,
      p.id,
      { id, kind: input.type, title, content, happenedAt: day },
      today,
      journal.unite(`${label} — ${contactLabel(r, p)}`, "noté", "retiré de sa fiche"),
    );
    const annulation = await enregistrer(ctx, "noter_echange", journal);
    ctx.log.info("écriture", {
      action: "noter_echange",
      kind: input.type,
      created: done.created,
      last_contact_moved: done.lastContactMoved,
    });
    const after = (await readReseau(ctx.db)) ?? r;
    const last = personOf(after, p.id).last_contact_at;
    return {
      statut: done.created ? ("note" as const) : ("deja_note" as const),
      contact: contactRef(after, p.id),
      echange,
      dernier_contact_le: last,
      annulation,
      message: done.created
        ? `Noté sur la fiche de ${contactLabel(after, personOf(after, p.id))} : ${label}.${done.lastContactMoved ? ` Dernier contact : ${day}.` : ""} Kairo n'a contacté personne.`
        : `Déjà noté : ${label}. Rien n'a été ajouté en double.`,
    };
  },

  render(out) {
    return `${out.message} · contact ${out.contact.id}${annulationTexte(out.annulation)}`;
  },
});
