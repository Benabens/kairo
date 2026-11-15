/**
 * Les e-mails de la sentinelle : alerte (étape, phrase, temps, capture jointe), « rétabli », et le
 * résumé quotidien des dernières 24 h. Du texte et des chiffres ; jamais un lien de connexion, un
 * code ou une adresse de compte.
 */
import type { Mail } from "./notify.js";
import type { State } from "./state.js";
import { type RunRecord, STEP_LABELS, type StepId, type StepResult } from "./types.js";

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}

export function seconds(ms: number): string {
  return ms >= 10_000 ? `${Math.round(ms / 1000)} s` : `${(ms / 1000).toFixed(1).replace(".", ",")} s`;
}

const WRAP = (body: string) =>
  `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px;line-height:1.5;color:#111">${body}</div>`;

function healthLink(appUrl: string): string {
  return `<p style="color:#555">Historique : <a href="${esc(appUrl)}/reglages#sante">Réglages › Santé</a>.</p>`;
}

export function alertMail(steps: StepResult[], failures: Partial<Record<StepId, number>>, appUrl: string, at: Date): Mail {
  const names = steps.map((s) => STEP_LABELS[s.id]).join(", ");
  const rows = steps
    .map((s) => {
      const where = s.url ? `<br><span style="color:#555">Page : ${esc(s.url)}</span>` : "";
      const shot = s.screenshot ? `<br><span style="color:#555">Capture jointe : ${s.id}.png</span>` : "";
      return `<li style="margin-bottom:12px"><strong>${esc(STEP_LABELS[s.id])}</strong> — ${failures[s.id] ?? 2} échecs de suite<br>${esc(s.detail)}<br><span style="color:#555">Durée de l'étape : ${seconds(s.ms)}</span>${where}${shot}</li>`;
    })
    .join("");
  return {
    subject: `Kairo · sentinelle : en panne — ${names}`,
    html: WRAP(
      `<p>La sentinelle a vu ${steps.length > 1 ? "ces étapes échouer" : "cette étape échouer"} deux passages de suite (dernier passage : ${at.toISOString().slice(0, 16).replace("T", " ")} UTC).</p><ul>${rows}</ul><p>Un e-mail « rétabli » partira au premier passage au vert.</p>${healthLink(appUrl)}`,
    ),
    attachments: steps.filter((s) => s.screenshot).map((s) => ({ filename: `${s.id}.png`, content: s.screenshot as Buffer })),
  };
}

export function recoveredMail(ids: StepId[], appUrl: string): Mail {
  const names = ids.map((id) => STEP_LABELS[id]).join(", ");
  return {
    subject: `Kairo · sentinelle : rétabli — ${names}`,
    html: WRAP(`<p>De nouveau au vert : ${esc(names)}.</p>${healthLink(appUrl)}`),
  };
}

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  if (v.length === 0) return 0;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? (v[mid] as number) : ((v[mid - 1] as number) + (v[mid] as number)) / 2;
}

export interface StepSummary {
  id: StepId;
  runs: number;
  ok: number;
  fail: number;
  warn: number;
  medianMs: number;
  maxMs: number;
  lastProblem: string | null;
}

export function summarize(runs: RunRecord[], since: Date): StepSummary[] {
  const recent = runs.filter((r) => Date.parse(r.startedAt) >= since.getTime());
  const by = new Map<StepId, StepSummary & { times: number[] }>();
  for (const run of recent) {
    for (const s of run.steps) {
      if (s.status === "skip") continue;
      const cur = by.get(s.id) ?? { id: s.id, runs: 0, ok: 0, fail: 0, warn: 0, medianMs: 0, maxMs: 0, lastProblem: null, times: [] };
      cur.runs += 1;
      cur[s.status] += 1;
      cur.times.push(s.ms);
      if (s.status !== "ok") cur.lastProblem = s.detail;
      by.set(s.id, cur);
    }
  }
  return [...by.values()].map(({ times, ...s }) => ({ ...s, medianMs: median(times), maxMs: Math.max(0, ...times) }));
}

export function digestMail(state: State, now: Date, appUrl: string): Mail {
  const since = new Date(now.getTime() - 24 * 3600_000);
  const runs = state.runs.filter((r) => Date.parse(r.startedAt) >= since.getTime());
  const green = runs.filter((r) => r.ok).length;
  const red = Object.entries(state.streaks)
    .filter(([, s]) => s?.lastStatus === "fail")
    .map(([id]) => STEP_LABELS[id as StepId]);
  const emails = runs.reduce((n, r) => n + r.loginEmails, 0);
  const rows = summarize(state.runs, since)
    .map(
      (s) =>
        `<tr><td>${esc(STEP_LABELS[s.id])}</td><td align="right">${s.ok}/${s.runs}</td><td align="right">${s.fail}</td><td align="right">${s.warn}</td><td align="right">${seconds(s.medianMs)}</td><td align="right">${seconds(s.maxMs)}</td></tr>${
          s.lastProblem ? `<tr><td colspan="6" style="color:#555;padding-bottom:8px">Dernier signal : ${esc(s.lastProblem)}</td></tr>` : ""
        }`,
    )
    .join("");
  const status = red.length ? `<p><strong>Encore en panne :</strong> ${esc(red.join(", "))}.</p>` : "<p>Rien en panne en ce moment.</p>";
  return {
    subject: `Kairo · sentinelle : ${green}/${runs.length} passages au vert sur 24 h${red.length ? ` — ${red.length} en panne` : ""}`,
    html: WRAP(
      `${status}<table cellpadding="4" style="border-collapse:collapse"><tr><th align="left">Étape</th><th>Au vert</th><th>Échecs</th><th>Avertis.</th><th>Médiane</th><th>Max</th></tr>${rows}</table><p style="color:#555">E-mails de connexion demandés par la sentinelle : ${emails} (quota Resend : chaque e-mail compte deux fois, à l'envoi et à la réception).</p>${healthLink(appUrl)}`,
    ),
  };
}
