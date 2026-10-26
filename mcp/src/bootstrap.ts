/**
 * Assemblage du serveur Kairo : registre découvert + moteur + dépendances par défaut. Seul point
 * d'entrée partagé par stdio (`server.ts`), HTTP (phase 2A) et les tests — un transport n'a besoin
 * que de `createKairoEngine()` et d'un résolveur de compte.
 */
import { randomBytes } from "node:crypto";
import type { Clock } from "./core/clock.js";
import { createEngine, type Engine } from "./core/engine.js";
import { type Quota, tokenBucketQuota } from "./core/quota.js";
import { discoverRegistry, type Registry } from "./core/registry.js";
import { createStateSealer } from "./core/request-state.js";
import { createLogger, type Logger, levelFromEnv } from "./observability/logger.js";
import type { Tracer } from "./observability/tracing.js";

export const SERVER_INFO = { name: "kairo", version: "0.2.0", title: "Kairo" } as const;

export const INSTRUCTIONS =
  "Kairo est le CRM de recherche de stage / d'emploi de la personne connectée. Les outils lisent SON compte " +
  "(offres notées par Kairo, échéances, candidatures) : ne recalcule jamais une note, cite-la telle quelle avec sa " +
  "raison. Un id d'offre se passe à l'outil `offre` pour le détail ; ne montre pas les id bruts à la personne.";

export interface KairoEngineOptions {
  registry?: Registry;
  log?: Logger;
  tracer?: Tracer;
  quota?: Quota;
  clock?: Clock;
  /** 32 octets. Défaut : aléatoire par processus (un requestState ne survit pas à un redémarrage). */
  stateKey?: Uint8Array;
}

export async function createKairoEngine(opts: KairoEngineOptions = {}): Promise<Engine> {
  return createEngine({
    registry: opts.registry ?? (await discoverRegistry()),
    server: { ...SERVER_INFO, instructions: INSTRUCTIONS },
    sealer: createStateSealer(opts.stateKey ?? randomBytes(32)),
    // Garde-fou par processus : 120 appels en rafale, 2 rendus par seconde.
    quota: opts.quota ?? tokenBucketQuota({ capacity: 120, refillPerSecond: 2 }),
    log: opts.log ?? createLogger({ level: levelFromEnv(process.env.KAIRO_MCP_LOG_LEVEL) }),
    tracer: opts.tracer,
    clock: opts.clock,
  });
}
