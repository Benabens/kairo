/**
 * Demander quelque chose à la personne au milieu d'un appel (élicitation), d'une seule façon
 * pour la capacité, quelle que soit l'ère du client :
 *
 *   const r = await ctx.input.elicit("confirmer", { message: "Ajouter à ta wishlist ?", schema: z.object({ ok: z.boolean() }) });
 *
 * - 2026-07-28 (MRTR) : la première exécution s'arrête sur `InputRequiredSignal`, le moteur rend
 *   un `InputRequiredResult` (`inputRequests` + `requestState` scellé) ; le client relance la même
 *   requête avec `inputResponses`, le moteur ré-exécute la capacité, et cette fois `elicit` rend
 *   la réponse.
 * - 2025-11-25 : le moteur envoie lui-même `elicitation/create` au client et ré-exécute.
 *
 * Conséquence, règle dure : **une capacité ne produit aucun effet de bord avant son dernier
 * `elicit`** (elle peut être exécutée plusieurs fois jusqu'à ce point). Les écritures viennent après.
 */
import type { z } from "zod";
import { toElicitationSchema } from "./schema.js";

export type ElicitAnswer<T> = { action: "accept"; content: T } | { action: "decline" } | { action: "cancel" };

export interface ElicitSpec<S extends z.ZodObject> {
  message: string;
  /** Objet plat de primitives (string, number, boolean, enum) — contrainte de la spec. */
  schema: S;
}

export interface InputBroker {
  elicit<S extends z.ZodObject>(key: string, spec: ElicitSpec<S>): Promise<ElicitAnswer<z.output<S>>>;
}

export interface ElicitRequest {
  method: "elicitation/create";
  params: { mode: "form"; message: string; requestedSchema: Record<string, unknown> };
}

/** Jeté par `elicit` quand la réponse manque : le moteur l'attrape, jamais la capacité. */
export class InputRequiredSignal extends Error {
  constructor(
    readonly key: string,
    readonly request: ElicitRequest,
  ) {
    super(`input required: ${key}`);
    this.name = "InputRequiredSignal";
  }
}

const KEY = /^[a-z][a-z0-9_]{0,63}$/;

/** Broker sur un jeu de réponses déjà obtenues (tours précédents). Réponse invalide = redemandée. */
export function answersBroker(answers: Record<string, unknown>): InputBroker {
  return {
    async elicit(key, spec) {
      if (!KEY.test(key)) throw new Error(`Clé d'élicitation invalide : « ${key} » (snake_case).`);
      const raw = answers[key] as { action?: unknown; content?: unknown } | undefined;
      if (raw && (raw.action === "decline" || raw.action === "cancel")) return { action: raw.action };
      if (raw && raw.action === "accept") {
        const parsed = spec.schema.safeParse(raw.content ?? {});
        if (parsed.success) return { action: "accept", content: parsed.data };
      }
      throw new InputRequiredSignal(key, {
        method: "elicitation/create",
        params: { mode: "form", message: spec.message, requestedSchema: toElicitationSchema(spec.schema) },
      });
    },
  };
}
