/**
 * « À faire » d'Aujourd'hui (choix de Ben du 17/10/2026) — fonctions PURES, testées seules.
 *
 * Deux sortes de lignes :
 * - les tâches que la personne écrit (texte libre, cochées à la main) ;
 * - les tâches AUTO, que Kairo déduit de l'état réel (relance due, dossier prêt à valider ou à
 *   envoyer, réponse à traiter, test en ligne, entretien, date limite demain). Elles ne sont
 *   jamais stockées : elles disparaissent d'elles-mêmes quand la chose est faite. Cochée à la main,
 *   une tâche auto est seulement « vue » (sa clé est gardée) ; elle revient si l'échéance change.
 *
 * Stockage : table `todo` (migration 130, par compte) quand elle existe, sinon ce navigateur
 * (`localStorage`) — voir `components/today/use-todos.ts`.
 */
import { daysBetween, parisDay, type DeadlineItem, type DueAction } from "./dashboard";

export const TODO_TEXT_MAX = 280;
/** Au-delà, l'écriture est refusée (garde-fou d'abus, le même que la base). */
export const TODO_MAX_ROWS = 1000;

export interface TodoItem {
  id: string;
  text: string;
  /** ISO datetime. */
  createdAt: string;
  /** ISO datetime, ou null tant que la tâche est ouverte. */
  doneAt: string | null;
}

/** Les tâches de la personne et les clés des tâches auto qu'elle a cochées (clé → quand). */
export interface TodoState {
  items: TodoItem[];
  acks: Record<string, string>;
}

export const EMPTY_TODO_STATE: TodoState = { items: [], acks: {} };

/** Texte d'une tâche : espaces resserrés, caractères de contrôle retirés, 280 au plus ; vide → null. */
export function cleanTodoText(raw: string): string | null {
  const text = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (text === "") return null;
  return text.length > TODO_TEXT_MAX ? text.slice(0, TODO_TEXT_MAX).trimEnd() : text;
}

/** Une clé de tâche auto (`relance:app-1:2026-07-14`) : la même forme que la contrainte de la base. */
export function isAutoKey(key: unknown): key is string {
  return typeof key === "string" && /^[a-z_]+:[A-Za-z0-9:_.-]{1,160}$/.test(key);
}

/** Lecture tolérante (localStorage, réponse du serveur) : ce qui n'a pas la bonne forme est écarté. */
export function parseTodoState(raw: unknown): TodoState {
  if (!raw || typeof raw !== "object") return EMPTY_TODO_STATE;
  const r = raw as { items?: unknown; acks?: unknown };
  const items: TodoItem[] = [];
  const seen = new Set<string>();
  for (const it of Array.isArray(r.items) ? r.items : []) {
    if (!it || typeof it !== "object") continue;
    const { id, text, createdAt, doneAt } = it as Record<string, unknown>;
    if (typeof id !== "string" || id === "" || seen.has(id) || typeof text !== "string" || typeof createdAt !== "string") continue;
    const clean = cleanTodoText(text);
    if (!clean) continue;
    seen.add(id);
    items.push({ id, text: clean, createdAt, doneAt: typeof doneAt === "string" ? doneAt : null });
  }
  const acks: Record<string, string> = {};
  if (r.acks && typeof r.acks === "object" && !Array.isArray(r.acks)) {
    for (const [k, v] of Object.entries(r.acks as Record<string, unknown>)) if (isAutoKey(k) && typeof v === "string") acks[k] = v;
  }
  return { items, acks };
}

/* ------------------------------------------------------------------ */
/* Tâches auto                                                         */
/* ------------------------------------------------------------------ */

export interface AutoTask {
  key: string;
  /** Le geste (« Relancer », « Valider le dossier », « Répondre à l'offre »). */
  text: string;
  /** L'entreprise et l'offre. */
  detail: string;
  /** L'échéance (date ISO), quand il y en a une. */
  due: string | null;
  /** Ce que la ligne ouvre : la fiche (et la section à mettre en avant), ou une page. */
  open: { opportunityId: string; focus: "dossier" | "runner" | null } | { href: string };
}

/** Un rappel de préparation (migration 143) : l'entreprise et la date choisies dans son plan. */
export interface PrepReminder {
  companyKey: string;
  name: string;
  remindOn: string;
}

/** Le rappel d'une préparation entre dans « À faire » une semaine avant sa date. */
export const PREP_REMINDER_LEAD_DAYS = 7;

const PREP_TEXT: Partial<Record<string, string>> = {
  prep_ready: "Valider le dossier",
  prep_needs_human: "Finir l'envoi toi-même",
};

/**
 * Les tâches auto du jour, de la plus urgente à la moins :
 * - relance en retard ou du jour (candidature envoyée ou relancée) ;
 * - dossier prêt : à valider, validé (à envoyer), à corriger ;
 * - réponse reçue, à traiter ; offre reçue, à laquelle répondre ;
 * - test en ligne à rendre d'ici demain ; entretien aujourd'hui ou demain (à préparer) ;
 * - date limite de candidature aujourd'hui ou demain (signal ou Wishlist).
 */
export function autoTasks(input: { actions: DueAction[]; deadlines: DeadlineItem[]; today: string; prep?: PrepReminder[] }): AutoTask[] {
  const { today } = input;
  const out: AutoTask[] = [];
  const soon = (day: string | null) => day !== null && daysBetween(today, day) <= 1;
  for (const { o, a, step, next } of input.actions) {
    const detail = `${o.company} · ${o.title}`;
    const focus = next.resume === "dossier" || next.resume === "runner" ? next.resume : null;
    const base = { detail, open: { opportunityId: o.id, focus } };
    if ((step === "sent" || step === "followed_up") && (next.urgency === "overdue" || next.urgency === "today")) {
      out.push({ ...base, key: `relance:${a.id}:${next.dueAt}`, text: "Relancer", due: next.dueAt });
    } else if (step === "prep_ready" || step === "prep_needs_human") {
      out.push({ ...base, key: `dossier:${a.id}:${step}`, text: PREP_TEXT[step]!, due: next.dueAt });
    } else if (step === "prep_approved") {
      out.push({ ...base, key: `dossier:${a.id}:${step}`, text: next.label, due: next.dueAt });
    } else if (step === "replied") {
      out.push({ ...base, key: `reponse:${a.id}:${parisDay(a.lastContactAt ?? a.appliedAt ?? today)}`, text: "Traiter la réponse", due: next.urgency === "overdue" ? next.dueAt : null });
    } else if (step === "offer") {
      out.push({ ...base, key: `offre:${a.id}`, text: "Répondre à l'offre", due: next.dueAt });
    } else if (step === "oa" && soon(next.dueAt)) {
      out.push({ ...base, key: `test:${a.id}:${next.dueAt}`, text: "Passer le test en ligne", due: next.dueAt });
    } else if ((step === "phone_screen" || step === "tech_interview" || step === "final_round") && next.resume === "link" && soon(next.dueAt)) {
      out.push({ ...base, key: `entretien:${a.id}:${next.dueAt}`, text: "Préparer l'entretien", due: next.dueAt });
    }
  }
  for (const d of input.deadlines) {
    if (d.what !== "candidature" || d.days > 1) continue;
    out.push({
      key: `limite:${d.o.id}:${d.day}`,
      text: d.app ? "Envoyer la candidature" : "Postuler ou ignorer",
      detail: `${d.o.company} · ${d.o.title}`,
      due: d.day,
      open: { opportunityId: d.o.id, focus: null },
    });
  }
  for (const r of input.prep ?? []) {
    if (daysBetween(today, r.remindOn) > PREP_REMINDER_LEAD_DAYS) continue;
    out.push({
      key: `prepa:${r.companyKey}:${r.remindOn}`,
      text: "Préparer les candidatures",
      detail: r.name,
      due: r.remindOn,
      open: { href: `/entrainement/preparation/${r.companyKey}` },
    });
  }
  const seen = new Set<string>();
  return out
    .filter((t) => (seen.has(t.key) ? false : (seen.add(t.key), true)))
    .sort((x, y) => (x.due ?? "9999").localeCompare(y.due ?? "9999") || x.text.localeCompare(y.text, "fr"));
}

/** Les tâches auto encore à faire : celles que la personne n'a pas déjà cochées. */
export function openAutoTasks(autos: AutoTask[], acks: Record<string, string>): AutoTask[] {
  return autos.filter((t) => !acks[t.key]);
}

/** Tâches de la personne : les ouvertes (plus anciennes d'abord), puis les faites (plus récentes d'abord). */
export function splitItems(items: TodoItem[]): { open: TodoItem[]; done: TodoItem[] } {
  const open = items.filter((i) => !i.doneAt).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const done = items.filter((i) => i.doneAt).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!));
  return { open, done };
}

/** Les clés vues dont la tâche n'existe plus (relance faite, date passée) : à oublier. */
export function staleAcks(acks: Record<string, string>, autos: AutoTask[], now: string, keepDays = 30): string[] {
  const live = new Set(autos.map((t) => t.key));
  return Object.entries(acks)
    .filter(([k, at]) => !live.has(k) && daysBetween(at, now) > keepDays)
    .map(([k]) => k);
}
