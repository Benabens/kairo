/**
 * Banc de conformance : le VRAI registre découvert (outils, ressources, prompts, apps, extension
 * Tasks) sur la base d'écriture en mémoire (`testing/write-db.ts`), plus trois capacités de banc
 * préfixées `banc` qui n'existent qu'ici :
 *
 * - `banc_erreur` (outil) et `banc://erreur/{code}` (modèle) jettent la `KairoError` demandée :
 *   on vérifie, de bout en bout et par transport, la traduction en `isError` + `_meta` (outil) et
 *   en code JSON-RPC (-32010…-32014, ARCHITECTURE.md § 9) ;
 * - `banc_executeur` joue l'exécuteur des candidatures (Railway / Mac) : il termine les travaux en
 *   file, pour suivre une tâche jusqu'à `completed` quand le serveur tourne dans un AUTRE processus
 *   (stdio réel) et que le test ne peut pas toucher la base.
 *
 * Utilisé par le serveur stdio enfant (`_stdio-server.mts`), le serveur HTTP des tests
 * (`_http.mts`) et l'entrée de la suite officielle (`serve-suite.mts`). Jamais chargé en prod.
 */
import { z } from "zod";
import type { AuthContext } from "../auth/principal.js";
import { type AnyCapability, defineResourceTemplate, defineTool } from "../core/capability.js";
import type { Engine } from "../core/engine.js";
import { ERROR_CODES, KairoError } from "../core/errors.js";
import { buildRegistry, discoverRegistry, type Registry } from "../core/registry.js";
import { testAuth, testEngine } from "../testing/context.js";
import { type WriteDb, writeDb } from "../testing/write-db.js";

export const TODAY = "2026-01-10";
export const STATE_KEY = new Uint8Array(32).fill(11);

const code = z.enum(ERROR_CODES);

export const bancErreur = defineTool({
  name: "banc_erreur",
  title: "Banc : erreur",
  description: "Banc de conformance : jette l'erreur Kairo demandée.",
  input: z.object({ code }),
  output: z.object({ jamais: z.boolean() }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  run: async (_ctx, a) => {
    throw new KairoError(a.code, `Erreur de banc : ${a.code}`, a.code === "quota_depasse" ? { retryAfterMs: 1500 } : {});
  },
  render: () => "jamais",
});

export const bancErreurRessource = defineResourceTemplate({
  uriTemplate: "banc://erreur/{code}",
  name: "banc_erreur",
  title: "Banc : erreur",
  description: "Banc de conformance : lecture qui jette l'erreur Kairo demandée.",
  mimeType: "text/plain",
  variables: z.object({ code }),
  read: async (_ctx, v) => {
    throw new KairoError(v.code, `Erreur de banc : ${v.code}`);
  },
});

function executeur(w: WriteDb) {
  return defineTool({
    name: "banc_executeur",
    title: "Banc : exécuteur",
    description: "Banc de conformance : termine les travaux de candidature en file (comme l'exécuteur Railway).",
    input: z.object({}),
    output: z.object({ termines: z.number() }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async () => {
      let termines = 0;
      for (const job of w.db.apply_job) {
        if (job.status !== "queued" && job.status !== "running") continue;
        Object.assign(job, { status: "done", started_at: new Date().toISOString(), finished_at: new Date().toISOString() });
        const app = w.db.application.find((a) => a.id === job.application_id);
        if (app) app.apply_status = "drafted";
        termines++;
      }
      return { termines };
    },
    render: (o) => `${o.termines} travail(aux) terminé(s)`,
  });
}

/** Registre réel + capacités de banc (même validation au démarrage que la prod). */
export async function bancRegistry(w: WriteDb): Promise<Registry> {
  const real = await discoverRegistry();
  const caps: AnyCapability[] = [
    ...real.tools,
    ...real.resources,
    ...real.templates,
    ...real.prompts,
    ...real.apps,
    bancErreur,
    bancErreurRessource,
    executeur(w),
  ];
  return buildRegistry(
    caps.map((def, i) => ({ def, source: `banc#${i}` })),
    real.extensions.map((def, i) => ({ def, source: `banc-ext#${i}` })),
  );
}

export interface Banc {
  engine: Engine;
  auth: AuthContext;
  w: WriteDb;
}

export async function createBanc(opts: { stateKey?: Uint8Array } = {}): Promise<Banc> {
  const w = writeDb(TODAY);
  const engine = await testEngine({ registry: await bancRegistry(w), stateKey: opts.stateKey ?? STATE_KEY });
  return { engine, auth: testAuth(w.client), w };
}
