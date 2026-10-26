/**
 * Serveur Streamable HTTP RÉEL (port libre, 127.0.0.1) branché sur le banc de conformance.
 *
 * - mode `jeton` (tests) : vrai vérificateur JWT (`auth/http/verify.ts`) sur un JWKS local, vrai
 *   résolveur (`createHttpAuth`, paywall compris) ; le client du compte est la base du banc ;
 * - mode `ouvert` (suite officielle seulement, `serve-suite.mts`) : toute requête agit comme le
 *   compte de test, sans jeton — la suite officielle ne sait pas présenter un jeton porteur.
 */
import type { JWTPayload } from "jose";
import { createHttpAuth } from "../auth/http/resolver.js";
import { createTokenVerifier } from "../auth/http/verify.js";
import { ISSUER, type Keys, makeKeys, PUBLIC_URL, signToken } from "../transport/http/testkit.mjs";
import { type HttpServeOptions, serveHttp } from "../transport/http.js";
import { type Banc, createBanc } from "./_banc.mjs";

export interface BancHttp {
  banc: Banc;
  url: string;
  port: number;
  keys: Keys;
  /** Jeton « Supabase OAuth » signé par le JWKS local (claims : `sub` d'un autre compte…). */
  token(claims?: JWTPayload): Promise<string>;
  close(): Promise<void>;
}

export async function startBancHttp(
  opts: { mode?: "jeton" | "ouvert"; port?: number; over?: Partial<HttpServeOptions> } = {},
): Promise<BancHttp> {
  const banc = await createBanc();
  const keys = await makeKeys();
  const auth = createHttpAuth({
    verify: createTokenVerifier({ issuer: ISSUER, resource: PUBLIC_URL, keys: keys.jwks }),
    supabaseUrl: "https://ref-test.supabase.co",
    supabaseAnonKey: "anon",
    createDb: () => banc.w.client,
  });
  const binding = await serveHttp({
    engine: banc.engine,
    port: opts.port ?? 0,
    host: "127.0.0.1",
    publicUrl: PUBLIC_URL,
    resolveAuth: opts.mode === "ouvert" ? async () => banc.auth : auth.resolver,
    // Suite officielle (port fixe) : elle se présente comme une page locale (`dns-rebinding-protection`).
    allowedOrigins: [
      "https://app.kairocareer.app",
      ...(opts.mode === "ouvert" && opts.port ? [`http://127.0.0.1:${opts.port}`, `http://localhost:${opts.port}`] : []),
    ],
    allowedHosts: ["127.0.0.1", "localhost"],
    authorizationServers: [ISSUER],
    ...opts.over,
  });
  return {
    banc,
    url: `http://127.0.0.1:${binding.port}/mcp`,
    port: binding.port,
    keys,
    token: (claims) => signToken(keys, claims),
    close: () => binding.close(),
  };
}
