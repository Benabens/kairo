import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { KairoError } from "../../core/errors.js";
import { annulationRef, annulationTexte, enregistrer, Journal } from "../../kairo/annulation.js";
import { assertWriteAccess } from "../../kairo/ecritures.js";
import {
  type ContactPatch,
  clean,
  contactLabel,
  contactRef,
  linkedinSaid,
  linkedinUrlOf,
  lire,
  normalizePhone,
  orgNameKey,
  type PersonRow,
  patchRow,
  personOf,
  readReseau,
  TIE_LABELS,
  updatePerson,
} from "../../kairo/reseau-ecriture.js";
import { inline } from "../../kairo/tiers.js";
import { uuidArg } from "./_ecriture.js";
import {
  champsFiche,
  confirmerReseau,
  contactRefSchema,
  indicatif,
  NOTE_DECIDE,
  note,
  RIEN_ENVOYE,
  refuseIllisible,
  tieEcart,
} from "./_reseau.js";

/** Champs de la fiche : libellé, et s'il peut être montré (jamais une coordonnée ni le contexte de rencontre). */
const FIELDS: { key: keyof PersonRow; label: string; shown: boolean }[] = [
  { key: "first_name", label: "prénom", shown: true },
  { key: "last_name", label: "nom", shown: true },
  { key: "descriptor", label: "descripteur", shown: true },
  { key: "title", label: "poste", shown: true },
  { key: "location", label: "ville", shown: true },
  { key: "met_context", label: "comment vous vous connaissez", shown: false },
  { key: "email", label: "e-mail", shown: false },
  { key: "phone", label: "téléphone", shown: false },
  { key: "linkedin_url", label: "profil LinkedIn", shown: false },
];

export default defineTool({
  name: "modifier_contact",
  title: "Compléter ou corriger un contact",
  description:
    "Complète ou corrige la fiche d'un contact du Réseau (identifiant rendu par `contacts` ou `ajouter_contact`), comme le formulaire " +
    "« Modifier » de l'app : prénom, nom, descripteur, poste, ville, comment vous vous connaissez, et — seulement si la personne les " +
    "donne — e-mail, téléphone, profil LinkedIn. Une valeur existante n'est JAMAIS remplacée par du vide ; une correction est montrée " +
    "avant d'écrire. Les organisations et le type de lien passent par `lier_contact`, un échange par `noter_echange`. " +
    `Demande la confirmation. ${NOTE_DECIDE} ${RIEN_ENVOYE}`,
  input: z.object({
    contact_id: uuidArg("contact_id").describe("Le contact (rendu par `contacts`)."),
    note,
    ...champsFiche,
  }),
  output: z.object({
    statut: z.enum(["modifie", "rien_a_changer", "refusee"]).describe("rien_a_changer = la fiche dit déjà tout cela : rien d'écrit."),
    contact: contactRefSchema,
    ecrit: z
      .array(z.string())
      .describe("Champs écrits : « poste ajouté », « ville corrigée », « e-mail ajouté »… (jamais une coordonnée)."),
    ecartes: z.array(z.string()),
    annulation: annulationRef,
    message: z.string(),
  }),
  // Une correction remplace une valeur de la fiche (montrée avant) : destructif au sens de la spec. Rejouer = même état.
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const r = await readReseau(ctx.db);
    if (!r) refuseIllisible();
    const p = personOf(r, input.contact_id);
    const given = ["prenom", "nom", "descripteur", "poste", "ville", "rencontre", "email", "telephone", "linkedin", "pour_toi"] as const;
    if (!given.some((k) => input[k] !== undefined)) {
      throw new KairoError("entree_invalide", "Rien à changer : donne au moins un champ (poste, ville, e-mail…).");
    }

    // ---- ce qui est écrit dans les mots de la personne (règle de la Capture), le reste est écarté
    // Le nom se lit mot pour mot dans la note (`said` de la Capture), chacun pour soi : corriger le seul nom de famille est permis.
    const { ex, ecartes } = lire(r, {
      note: input.note,
      poste: input.poste,
      ville: input.ville,
      rencontre: input.rencontre,
      email: input.email,
      telephone: input.telephone,
      telephone_pays: input.telephone_pays,
    });
    const linkedin = linkedinSaid(input.note, input.linkedin);
    if (input.linkedin && !linkedin) ecartes.push("profil LinkedIn (son identifiant n'est pas dans tes mots)");
    const prenom = input.prenom && ditDans(input.note, input.prenom) ? input.prenom : null;
    const nom = input.nom && ditDans(input.note, input.nom) ? input.nom : null;
    if (input.prenom && !prenom) ecartes.push("prénom (absent de tes mots)");
    if (input.nom && !nom) ecartes.push("nom (absent de tes mots)");
    const patch: ContactPatch = {
      ...(prenom && { firstName: prenom }),
      ...(nom && { lastName: nom }),
      ...(input.descripteur && { descriptor: input.descripteur }),
      ...(ex.title && { title: ex.title }),
      ...(ex.city && { location: ex.city }),
      ...(ex.metContext && { metContext: ex.metContext }),
      ...(ex.email && { email: ex.email }),
      ...(ex.phone && { phone: normalizePhone(ex.phone, ex.phoneCountry).display }),
      ...(linkedin && { linkedinUrl: linkedin }),
    };
    // Seuls les champs qui CHANGENT partent (comme le formulaire de l'app) ; jamais une valeur vide.
    const row = Object.fromEntries(Object.entries(patchRow(patch)).filter(([k, v]) => same(k, p[k as keyof PersonRow]) !== same(k, v)));
    const tieNote = tieEcart(p, input.pour_toi);
    if (tieNote) ecartes.push(tieNote);
    if (input.pour_toi && !p.tie_kind) {
      row.tie_kind = input.pour_toi;
      const label = clean(input.pour_toi_mots ?? null, 60);
      if (label) row.tie_label = label;
    }

    const ecrit: string[] = [];
    const shown: string[] = [];
    const apercu: { objet: string; avant: string | null; apres: string | null }[] = [];
    for (const f of FIELDS) {
      if (!(f.key in row)) continue;
      const before = p[f.key];
      const verb = before ? (f.key === "location" ? "corrigée" : "corrigé") : f.key === "location" ? "ajoutée" : "ajouté";
      ecrit.push(`${f.label} ${verb}`);
      // Une coordonnée ne s'affiche jamais en clair, même dans l'aperçu.
      apercu.push(
        f.shown
          ? { objet: f.label, avant: before ? inline(before, 80) : null, apres: inline(row[f.key], 80) }
          : { objet: f.label, avant: before ? "renseigné" : null, apres: before ? "remplacé" : "ajouté" },
      );
      if (f.shown)
        shown.push(
          before ? `${f.label} : « ${inline(before, 80)} » → « ${inline(row[f.key], 80)} »` : `${f.label} : « ${inline(row[f.key], 80)} »`,
        );
      else if (f.key === "phone") shown.push(`${f.label} ${verb} (${indicatif(String(row.phone))})`);
      else shown.push(`${f.label} ${verb}${before ? " (l'ancien est remplacé)" : ""}`);
    }
    if (row.tie_kind) {
      ecrit.push(`pour toi : ${TIE_LABELS[row.tie_kind as keyof typeof TIE_LABELS]}`);
      apercu.push({ objet: "Pour toi", avant: null, apres: TIE_LABELS[row.tie_kind as keyof typeof TIE_LABELS] });
      shown.push(
        `pour toi : ${TIE_LABELS[row.tie_kind as keyof typeof TIE_LABELS]}${row.tie_label ? ` (« ${inline(row.tie_label, 60)} »)` : ""}`,
      );
    }
    if (Object.keys(row).length === 0) {
      return {
        statut: "rien_a_changer" as const,
        contact: contactRef(r, p.id),
        ecrit: [],
        ecartes,
        annulation: null,
        message: `La fiche de ${contactLabel(r, p)} dit déjà cela : rien n'a été écrit.${ecartes.length ? ` Non repris : ${ecartes.join(" ; ")}.` : ""}`,
      };
    }

    await assertWriteAccess(ctx.db);
    const corrections = FIELDS.some((f) => f.key in row && p[f.key]);
    const question = [
      `Modifier la fiche de ${contactLabel(r, p)} ?`,
      `${shown.join(" · ")}.`,
      corrections ? "Une correction remplace la valeur actuelle de la fiche." : "Rien de ce qu'elle porte n'est remplacé.",
      ecartes.length ? `Non repris : ${ecartes.join(" ; ")}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
    const decision = await confirmerReseau(
      ctx,
      question,
      [],
      [{ objet: contactLabel(r, p), avant: null, apres: "fiche modifiée" }, ...apercu],
    );
    if (!decision.ok) {
      return {
        statut: "refusee" as const,
        contact: contactRef(r, p.id),
        ecrit: [],
        ecartes,
        annulation: null,
        message: "Tu n'as pas confirmé : la fiche est inchangée.",
      };
    }

    // Annuler = remettre les valeurs d'avant (celles lues avant la question), tant que la fiche n'a pas rebougé.
    const journal = new Journal();
    await updatePerson(ctx.db, p.id, row, {
      unite: journal.unite(contactLabel(r, p), "fiche modifiée", "valeurs d'avant"),
      avant: p as unknown as Record<string, unknown>,
    });
    const annulation = await enregistrer(ctx, "modifier_contact", journal);
    ctx.log.info("écriture", { action: "modifier_contact", fields: Object.keys(row).length, corrections });
    const after = (await readReseau(ctx.db)) ?? r;
    const jobHint = "title" in row ? " Si son organisation a changé aussi : `lier_contact` (nouveau poste)." : "";
    return {
      statut: "modifie" as const,
      contact: contactRef(after, p.id),
      ecrit,
      ecartes,
      annulation,
      message: `Fiche de ${contactLabel(after, personOf(after, p.id))} modifiée : ${ecrit.join(", ")}.${jobHint}${
        ecartes.length ? ` Non repris : ${ecartes.join(" ; ")}.` : ""
      }`,
    };
  },

  render(out) {
    return `${out.message} · contact ${out.contact.id}${annulationTexte(out.annulation)}`;
  },
});

/** La valeur est écrite dans la note, en mots entiers, à la casse, aux accents et à la ponctuation près. */
function ditDans(text: string, value: string): boolean {
  const k = orgNameKey(value);
  return k !== "" && ` ${orgNameKey(text)} `.includes(` ${k} `);
}

/** Valeur comparable d'un champ (numéro en E.164, lien normalisé) : « déjà cela » ne réécrit rien. */
function same(key: string, value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "";
  if (key === "phone") return normalizePhone(value).e164;
  if (key === "linkedin_url") return (linkedinUrlOf(value) ?? "").toLowerCase();
  if (key === "email") return value.trim().toLowerCase();
  return clean(value, 400) ?? "";
}
