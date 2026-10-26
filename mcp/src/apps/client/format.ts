/**
 * Mise en forme pure (aucun DOM) : paliers de score, dates, jours restants, adresses.
 * Le score est affiché tel que Kairo l'a calculé — jamais recalculé ici, seulement coloré.
 */

export const APP_ORIGIN = "https://app.kairocareer.app";

/** Palier de couleur du score (DESIGN.md) : le chiffre reste toujours écrit. */
export function scoreTier(score: number | null): "hi" | "mid" | "low" | "min" | "none" {
  if (score === null || !Number.isFinite(score)) return "none";
  if (score >= 90) return "hi";
  if (score >= 75) return "mid";
  if (score >= 55) return "low";
  return "min";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Fiche de l'offre dans l'app (une offre cliquable = un vrai lien vers `/offres/<id>`). */
export function offerUrl(id: string): string | null {
  return UUID.test(id) ? `${APP_ORIGIN}/offres/${id.toLowerCase()}` : null;
}

/** Adresse d'annonce sûre à ouvrir (http/https seulement), sinon null. */
export function safeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

/** AAAA-MM-JJ du jour dans le fuseau de l'hôte (celui de la personne), sinon celui du navigateur. */
export function todayIso(timeZone?: string, now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  }
}

/** Partie date (AAAA-MM-JJ) d'une date ou d'un horodatage, sinon null. */
export function dateOnly(v: string | null | undefined): string | null {
  if (!v) return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(v);
  return m ? m[1] : null;
}

/** Jours calendaires de `from` à `to` (deux dates AAAA-MM-JJ). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** « 27 oct. », « 27 oct. 2027 » si l'année n'est pas celle de `today`. */
export function shortDate(iso: string, today: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  const sameYear = iso.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(d);
}

/** « lun. 27 oct. » */
export function dayHeading(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(d);
}

/** Jours restants en mots courts : « Aujourd'hui », « Demain », « J-5 », « Passée ». */
export function daysLabel(n: number): string {
  if (n < 0) return "Passée";
  if (n === 0) return "Aujourd'hui";
  if (n === 1) return "Demain";
  return `J-${n}`;
}

/** Urgence d'une échéance (DESIGN.md : danger ≤ 3 j, alerte ≤ 7 j). */
export function urgency(n: number): "danger" | "warn" | "calm" {
  if (n <= 3) return "danger";
  if (n <= 7) return "warn";
  return "calm";
}

/** Montant arrondi lisible : « 50 000 – 60 000 EUR ». */
export function salaryText(s: { min: number | null; max: number | null; devise: string | null }): string {
  const f = (n: number) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(n);
  const cur = s.devise ? ` ${s.devise}` : "";
  if (s.min !== null && s.max !== null && s.min !== s.max) return `${f(s.min)} – ${f(s.max)}${cur}`;
  const one = s.min ?? s.max;
  return one === null ? "—" : `${f(one)}${cur}`;
}

/**
 * Découpe un texte d'annonce brut en blocs : paragraphes (séparés par une ligne vide) et listes
 * (lignes qui commencent par « - », « • », « * »). Le texte reste du texte, jamais du HTML.
 */
export function textBlocks(text: string): ({ kind: "p"; text: string } | { kind: "ul"; items: string[] })[] {
  const out: ({ kind: "p"; text: string } | { kind: "ul"; items: string[] })[] = [];
  for (const chunk of text.replace(/\r\n?/g, "\n").split(/\n\s*\n/)) {
    const lines = chunk
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;
    let para: string[] = [];
    let list: string[] = [];
    const flushP = () => {
      if (para.length) out.push({ kind: "p", text: para.join(" ") });
      para = [];
    };
    const flushL = () => {
      if (list.length) out.push({ kind: "ul", items: list });
      list = [];
    };
    for (const l of lines) {
      const bullet = /^[-•*·]\s+(.*)$/.exec(l);
      if (bullet) {
        flushP();
        list.push(bullet[1]);
      } else {
        flushL();
        para.push(l);
      }
    }
    flushP();
    flushL();
  }
  return out;
}
