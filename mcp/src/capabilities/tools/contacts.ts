import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { listContacts } from "../../kairo/reseau.js";

export default defineTool({
  name: "contacts",
  title: "Contacts du Réseau",
  description:
    "Personnes du Réseau Kairo de la personne (lecture seule) : nom, intitulé, organisations et type de lien tel qu'enregistré " +
    "(y travaille, stage, y a travaillé, y connaît quelqu'un, ou à préciser), date du dernier contact. Filtrable par entreprise " +
    "(« qui je connais chez Optiver ? »). Jamais d'e-mail, de téléphone ni de note ; Kairo ne contacte personne.",
  input: z.object({
    entreprise: z
      .string()
      .max(200)
      .optional()
      .describe("Nom de l'entreprise : contacts liés à cette organisation (nom ou alias explicite)."),
    texte: z.string().max(200).optional().describe("Mots à chercher dans le nom, l'intitulé ou les organisations."),
    limite: z.number().int().min(1).max(100).optional().describe("Nombre au plus (défaut 30)."),
  }),
  output: z.object({
    disponible: z.boolean().describe("false = le Réseau n'est pas lisible sur ce compte."),
    contacts: z.array(
      z.object({
        id: z.string(),
        nom: z.string(),
        intitule: z.string().nullable(),
        organisations: z.array(z.object({ nom: z.string(), lien: z.string(), role: z.string().nullable(), principale: z.boolean() })),
        dernier_contact_le: z.string().nullable(),
      }),
    ),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },

  async run(ctx, input) {
    const rows = await listContacts(ctx.db, { ...input, limite: input.limite ?? 30 });
    return rows === null ? { disponible: false, contacts: [] } : { disponible: true, contacts: rows };
  },

  render(out) {
    if (!out.disponible) return "Le Réseau n'est pas lisible sur ton compte Kairo pour l'instant.";
    if (out.contacts.length === 0) return "Aucun contact du Réseau ne correspond.";
    return out.contacts
      .map((c, i) => {
        const orgs = c.organisations.map((o) => `${o.nom} (${o.lien}${o.role ? `, ${o.role}` : ""})`).join(" ; ");
        return `${i + 1}. ${c.nom}${c.intitule ? ` — ${c.intitule}` : ""}${orgs ? ` — ${orgs}` : ""}${c.dernier_contact_le ? ` · dernier contact ${c.dernier_contact_le}` : ""} · contact ${c.id}`;
      })
      .join("\n");
  },
});
