/**
 * Serveur stdio réel (même `serveStdio` que `server.ts`) sur le faux Supabase : lancé en
 * processus enfant par `transport/stdio.test.mts`. Pas de session, pas de réseau.
 */
import { serveStdio } from "../transport/stdio.js";
import { fakeDb, testAuth, testEngine } from "./context.js";

await serveStdio(await testEngine(), testAuth(fakeDb("2026-01-10")));
