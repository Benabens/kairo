/**
 * Ce que fait un passage. Le cron tourne toutes les heures ; tout ce qui ne coûte rien tourne à
 * chaque passage. Les deux étapes qui envoient un e-mail de connexion (quota Resend : 100 par jour,
 * e-mails reçus compris, partagés avec les vrais comptes) tournent une fois toutes les
 * `emailEveryHours` heures, décalées l'une de l'autre, et rejouent UNE fois l'heure suivante
 * après un premier échec (pour qu'un « 2 échecs de suite » ne prenne pas 8 h) ; au-delà, la série
 * est alertée et l'étape reprend son rythme. Un plafond sur 24 h glissantes coupe tout envoi.
 */
import type { Config } from "./config.js";
import type { State } from "./state.js";
import type { StepId } from "./types.js";

export const ORDER: StepId[] = ["landing", "google", "callback", "email-link", "email-code", "checkout", "pages", "wishlist"];

export interface Plan {
  steps: StepId[];
  /** Raison d'une étape écartée de ce passage (affichée comme « skip »). */
  skipped: Partial<Record<StepId, string>>;
}

const EMAIL_OFFSET: Partial<Record<StepId, number>> = { "email-link": 0, "email-code": 0.5 };

function emailDue(cfg: Config, state: State, id: StepId, hourUtc: number): boolean {
  const every = cfg.emailEveryHours;
  const offset = Math.floor((EMAIL_OFFSET[id] ?? 0) * every);
  if (every <= 1 || hourUtc % every === offset % every) return true;
  const streak = state.streaks[id];
  return streak?.lastStatus === "fail" && streak.failures < cfg.failsBeforeAlert;
}

export function planRun(cfg: Config, state: State, now: Date): Plan {
  const hour = now.getUTCHours();
  const steps: StepId[] = [];
  const skipped: Plan["skipped"] = {};
  for (const id of ORDER) {
    if (cfg.only && !cfg.only.has(id)) continue;
    if ((id === "email-link" || id === "email-code") && !cfg.only && !emailDue(cfg, state, id, hour)) {
      skipped[id] = `pas à cette heure-ci (une fois toutes les ${cfg.emailEveryHours} h)`;
      continue;
    }
    steps.push(id);
  }
  return { steps, skipped };
}
