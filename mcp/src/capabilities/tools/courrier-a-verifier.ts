import { z } from "zod";
import { defineTool } from "../../core/capability.js";
import { readCourrierAVerifier } from "../../kairo/courrier.js";

export default defineTool({
  name: "courrier_a_verifier",
  title: "Courrier à vérifier",
  description:
    "La file Courrier qui attend la décision de la personne, paginée. Ne rend jamais le corps de l'e-mail. Pour décider : " +
    "`appliquer_courrier` ou `ecarter_courrier` ; pour tout le courrier lu (pas seulement à vérifier), `courrier`.",
  input: z.object({
    limite: z.number().int().min(1).max(50).optional(),
    curseur: z.string().max(300).optional(),
  }),
  output: z.object({
    messages: z.array(
      z.object({
        id: z.string(),
        recu_le: z.string(),
        expediteur: z.string().nullable(),
        firme: z.string().nullable(),
        intitule: z.string().nullable(),
        proposition: z.string(),
        raison: z.string().nullable(),
        candidatures: z.array(
          z.object({
            id: z.string(),
            entreprise: z.string(),
            intitule: z.string(),
            lieu: z.string().nullable(),
            date: z.string().nullable(),
          }),
        ),
      }),
    ),
    curseur_suivant: z.string().nullable(),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  run: (ctx, input) => readCourrierAVerifier(ctx.db, input.limite ?? 20, input.curseur),
  render: (out) =>
    out.messages.length === 0
      ? "Aucun courrier à vérifier."
      : out.messages
          .map((m) => `${m.recu_le} · ${m.expediteur ?? "expéditeur inconnu"} · ${m.proposition}${m.raison ? ` — ${m.raison}` : ""}`)
          .join("\n"),
});
