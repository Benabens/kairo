/**
 * Confirmer une écriture quand le client ne sait pas poser de question (décision de Ben du 04/11,
 * mcp/docs/confirmation.md). Les capacités du client sont lues à chaque requête (`ClientView` :
 * `initialize` en 2025-11-25, `_meta` en 2026-07-28) :
 *
 * - client AVEC élicitation (formulaire) : rien ne change — la question est posée par le client,
 *   l'argument `confirme` n'est ni publié ni lu ;
 * - client SANS élicitation : chaque outil d'écriture (`readOnlyHint: false`) publie l'argument
 *   `confirme`. Sans `confirme: true`, l'outil s'arrête à sa question et le moteur rend un APERÇU
 *   (ce qui sera fait, sur quelles lignes, avant → après) — jamais une erreur, jamais une écriture.
 *   La description dit au modèle de montrer l'aperçu et d'obtenir l'accord explicite de la personne
 *   DANS LA CONVERSATION avant de rappeler avec `confirme: true`.
 *
 * Tout est fait ici, une fois pour tous les outils : un outil n'a rien à savoir du mode.
 */
import { z } from "zod";
import type { ToolDefinition } from "./capability.js";
import type { JsonObject } from "./extension.js";
import type { PreviewSignal } from "./interaction.js";
import { type ClientView, clientSupportsFormElicitation } from "./protocol.js";
import { type JsonSchema, toJsonSchema } from "./schema.js";

/** Nom de l'argument réservé aux outils d'écriture (aucun outil ne peut le déclarer lui-même). */
export const CONFIRME = "confirme";

export type ConfirmationMode = "elicitation" | "argument";

export function confirmationMode(client: ClientView): ConfirmationMode {
  return clientSupportsFormElicitation(client) ? "elicitation" : "argument";
}

export function isWriteTool(t: Pick<ToolDefinition, "annotations">): boolean {
  return !t.annotations.readOnlyHint;
}

const CONFIRME_ARG = z
  .boolean()
  .optional()
  .describe(
    "À ne mettre à true QU'APRÈS l'accord explicite de la personne dans la conversation, sur l'aperçu rendu par un " +
      "premier appel sans cet argument. Absent ou false = aperçu seulement, rien n'est écrit.",
  );

/**
 * Ajouté à la description d'un outil d'écriture pour un client sans élicitation. Court : la règle
 * complète est dans les instructions du serveur, dans l'argument `confirme` et dans chaque aperçu
 * (`pour_continuer`) — la répéter en entier sur 31 outils coûtait ~16 Ko de `tools/list` (phase 9).
 */
export const ARGUMENT_MODE_NOTE =
  "\n\nSans `confirme: true` : aperçu seulement, rien n'est écrit. Montre-le, attends le « oui » explicite de la " +
  "personne, puis rappelle avec les mêmes arguments et `confirme: true` — jamais de toi-même.";

/** Sortie publiée d'un aperçu (un outil d'écriture, client sans élicitation, appelé sans `confirme: true`). */
export const APERCU = z.object({
  statut: z
    .enum(["apercu", "question"])
    .describe("apercu = rien n'a été écrit, l'écriture attend l'accord de la personne ; question = Kairo a besoin de son choix."),
  outil: z.string(),
  message: z.string().describe("Ce que l'outil fera (ou la question), dans les mots de la personne."),
  changements: z
    .array(z.object({ objet: z.string(), avant: z.string().nullable(), apres: z.string().nullable() }))
    .describe("Avant → après, ligne par ligne."),
  choix: z
    .array(z.object({ libelle: z.string(), arguments: z.record(z.string(), z.unknown()) }))
    .describe("Question : chaque réponse possible et les arguments à AJOUTER à l'appel pour la donner."),
  pour_continuer: z.string().describe("Ce que le modèle doit faire ensuite."),
});

/**
 * Branche « aperçu » de l'`outputSchema` publié : le strict nécessaire pour qu'un client qui valide
 * `structuredContent` reconnaisse un aperçu (champs requis, sans `additionalProperties: false`).
 * Le schéma complet (`APERCU`) reste celui que le serveur applique avant d'envoyer ; le publier en
 * entier sur chaque outil d'écriture coûtait ~55 Ko de `tools/list` (phase 9).
 */
const APERCU_PUBLIE: JsonSchema = {
  type: "object",
  description: "Aperçu (rien n'a été écrit) ou question à choix : voir `pour_continuer`.",
  properties: { statut: { type: "string", enum: ["apercu", "question"] } },
  required: ["statut", "outil", "message", "changements", "choix", "pour_continuer"],
};

const inputCache = new WeakMap<z.ZodObject, JsonSchema>();
const outputCache = new WeakMap<z.ZodObject, JsonSchema>();

/** `inputSchema` publié : celui de l'outil, plus `confirme` pour un outil d'écriture sans élicitation. */
export function publishedInputSchema(t: ToolDefinition, mode: ConfirmationMode): JsonSchema {
  if (mode === "elicitation" || !isWriteTool(t)) return toJsonSchema(t.input, "input");
  let hit = inputCache.get(t.input);
  if (!hit) {
    hit = toJsonSchema(t.input.extend({ [CONFIRME]: CONFIRME_ARG }), "input");
    inputCache.set(t.input, hit);
  }
  return hit;
}

/**
 * `outputSchema` publié : celui de l'outil, ou — outil d'écriture sans élicitation — « sa sortie OU
 * un aperçu » (`anyOf`, racine objet). Un client qui valide `structuredContent` accepte les deux.
 */
export function publishedOutputSchema(t: ToolDefinition, mode: ConfirmationMode): JsonSchema {
  const own = toJsonSchema(t.output, "output");
  if (mode === "elicitation" || !isWriteTool(t)) return own;
  let hit = outputCache.get(t.output);
  if (!hit) {
    const { $schema, ...ownBody } = own;
    hit = { $schema, type: "object", anyOf: [ownBody, APERCU_PUBLIE] };
    outputCache.set(t.output, hit);
  }
  return hit;
}

export function publishedDescription(t: ToolDefinition, mode: ConfirmationMode): string {
  return mode === "argument" && isWriteTool(t) ? `${t.description}${ARGUMENT_MODE_NOTE}` : t.description;
}

/** Sépare `confirme` des arguments de l'outil (il n'atteint jamais l'outil, quel que soit le mode). */
export function splitConfirme(args: unknown): { args: Record<string, unknown>; confirmed: boolean } {
  if (typeof args !== "object" || args === null || Array.isArray(args)) return { args: {}, confirmed: false };
  const { [CONFIRME]: flag, ...rest } = args as Record<string, unknown>;
  // Seul le booléen `true` confirme : « true » en texte, 1, "oui"… = aperçu (prudence).
  return { args: rest, confirmed: flag === true };
}

/** `CallToolResult` d'un aperçu (ou d'une question à choix) : jamais `isError`, rien n'a été écrit. */
export function previewResult(tool: ToolDefinition, signal: PreviewSignal): JsonObject {
  const question = signal.kind === "question";
  const pour_continuer = question
    ? `Pose cette question à la personne (Kairo ne choisit jamais à sa place). Puis rappelle \`${tool.name}\` avec les ` +
      "mêmes arguments PLUS ceux du choix qu'elle a fait. Aucun choix ne lui convient : n'appelle rien."
    : "RIEN N'A ÉTÉ ÉCRIT. Montre cet aperçu à la personne et demande-lui son accord explicite. Seulement après un " +
      `« oui » de sa part dans la conversation, rappelle \`${tool.name}\` avec exactement les mêmes arguments et ` +
      "`confirme: true`. Un « non » ou une hésitation : n'appelle rien.";
  const structured = APERCU.parse({
    statut: question ? "question" : "apercu",
    outil: tool.name,
    message: signal.question,
    changements: signal.changements.map((c) => ({ objet: c.objet, avant: c.avant, apres: c.apres })),
    choix: signal.choix.map((c) => ({ libelle: c.libelle, arguments: c.arguments })),
    pour_continuer,
  });
  const lines = [
    question ? `QUESTION (rien n'a été écrit) — ${signal.question}` : `APERÇU (rien n'a été écrit) — ${signal.question}`,
    ...structured.changements.map((c) => `- ${c.objet} : ${c.avant ?? "—"} → ${c.apres ?? "—"}`),
    ...structured.choix.map((c, i) => `${i + 1}. ${c.libelle} → ajouter ${JSON.stringify(c.arguments)}`),
    pour_continuer,
  ];
  return { content: [{ type: "text", text: lines.join("\n") }], structuredContent: structured as JsonObject };
}
