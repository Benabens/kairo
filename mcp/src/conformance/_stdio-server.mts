/**
 * Serveur stdio RÉEL du banc de conformance (même `serveStdio` que `server.ts`), lancé en
 * processus enfant par les suites de conformance. Aucun réseau, aucune session.
 */
import { serveStdio } from "../transport/stdio.js";
import { createBanc } from "./_banc.mjs";

const banc = await createBanc();
await serveStdio(banc.engine, banc.auth);
