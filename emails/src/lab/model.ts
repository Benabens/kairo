/**
 * Contenu des deux e-mails du labo, commun aux trois directions : seule la mise en forme change.
 * Textes relus avec la skill ux-copy : tutoiement, une phrase « pourquoi », une action, zéro jargon.
 */
import { APP, OFFERS, SAMPLE_CODE, THRESHOLD, TODAY, type LabOffer } from "./data";
import { cleanTitle, closingLabel, dayLabel, placeOf, sentenceOf, tierOf } from "./facts";

export interface Row {
  href: string; // fiche DANS Kairo
  title: string;
  company: string;
  place: string;
  score: number;
  tier: ReturnType<typeof tierOf>;
  sentence: string;
  closing: string | null;
}

export interface Digest {
  subject: string;
  preheader: string;
  heading: string;
  date: string;
  why: string;
  soon: Row[]; // échéances proches, en tête
  best: Row[];
  cta: { label: string; href: string };
  footer: { why: string; settings: string; unsubscribe: string };
}

export const MAX_ROWS = 5;

const row = (o: LabOffer): Row => ({
  href: `${APP}/offres/${o.id}`,
  title: cleanTitle(o.title),
  company: o.company,
  place: placeOf(o),
  score: o.score,
  tier: tierOf(o.score),
  sentence: sentenceOf(o),
  closing: closingLabel(o.deadline, TODAY),
});

const list = (names: string[]) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}`;

export type SubjectStyle = "best" | "closing" | "names";

export function digest(subjectStyle: SubjectStyle = "best"): Digest {
  const rows = OFFERS.map(row);
  const soon = rows.filter((r) => r.closing).sort((a, b) => b.score - a.score);
  const best = rows.filter((r) => !r.closing).sort((a, b) => b.score - a.score);
  const shown = [...soon, ...best].slice(0, MAX_ROWS);
  const companies = [...new Set(shown.map((r) => r.company))];
  const first = soon[0];
  const subject =
    subjectStyle === "closing" && first
      ? `${first.company} ${first.closing!.replace("Clôture", "clôture")}, et tes meilleures offres du jour`
      : subjectStyle === "names"
        ? `Aujourd'hui dans Kairo : ${companies.slice(0, 3).join(", ")}`
        : `Tes meilleures offres du jour · ${companies.slice(0, 2).join(", ")}`;
  const others = companies.filter((c) => c !== first?.company);
  const preheader = first
    ? `${first.company} ${first.closing!.replace("Clôture", "clôture")}. Aussi : ${list(others)}.`
    : `${list(companies)}, choisies pour toi.`;
  return {
    subject,
    preheader,
    heading: "Tes meilleures offres du jour",
    date: dayLabel(TODAY),
    why: `Les nouvelles offres qui passent ton seuil de ${THRESHOLD}, les échéances proches d'abord.`,
    soon: shown.filter((r) => r.closing),
    best: shown.filter((r) => !r.closing),
    cta: { label: "Voir tout dans l'Inbox", href: `${APP}/inbox` },
    footer: {
      why: "Tu reçois cet e-mail une fois par jour parce que tu l'as activé dans Réglages.",
      settings: `${APP}/reglages`,
      // Étape 2 : lien signé vers une route qui coupe `alert_email` sans connexion (+ List-Unsubscribe).
      unsubscribe: `${APP}/reglages`,
    },
  };
}

export interface Login {
  subject: string;
  preheader: string;
  heading: string;
  why: string;
  code: string;
  cta: { label: string; href: string };
  detail: string;
  footer: string;
}

export function login(code = SAMPLE_CODE, link = `${APP}/auth/confirm?token_hash=exemple&type=email`): Login {
  return {
    subject: `Ton code Kairo : ${code}`,
    preheader: "Valable une heure, une seule fois. Tu n'as rien demandé ? Ignore cet e-mail.",
    heading: "Ton code de connexion",
    why: "Tu as demandé à te connecter à Kairo avec cette adresse.",
    code,
    cta: { label: "Se connecter à Kairo", href: link },
    detail:
      "Tape ce code sur la page de connexion, ou utilise le bouton depuis cet appareil. L'un ou l'autre marche une heure, une seule fois.",
    footer: "Tu n'as rien demandé ? Ignore cet e-mail : sans ce code, personne ne peut entrer.",
  };
}

export const EDITOR_LINE = "Kairo, édité par Benabens";
export const LAB_NOTE =
  "Aperçu du labo : vraies offres de ton compte (22/11), mises en forme pour comparer. Rien n'a été marqué comme envoyé.";
export const LAB_NOTE_LOGIN = "Aperçu du labo : code d'exemple, le bouton ne connecte pas.";

/** Version texte, la même pour les trois directions. */
export function digestText(d: Digest, lab = false): string {
  const line = (r: Row) =>
    [`${r.score} · ${r.title}`, `${r.company}${r.place ? ` · ${r.place}` : ""}${r.closing ? ` · ${r.closing}` : ""}`, r.sentence, r.href].join("\n");
  const parts = [
    d.heading,
    d.why,
    ...(d.soon.length ? ["CLÔTURE BIENTÔT", ...d.soon.map(line)] : []),
    ...(d.best.length ? ["LES MIEUX NOTÉES", ...d.best.map(line)] : []),
    `${d.cta.label} : ${d.cta.href}`,
    "—",
    d.footer.why,
    `Changer le seuil : ${d.footer.settings}`,
    `Ne plus le recevoir : ${d.footer.unsubscribe}`,
    EDITOR_LINE,
  ];
  if (lab) parts.unshift(LAB_NOTE);
  return parts.join("\n\n");
}

export function loginText(l: Login, lab = false): string {
  const parts = [l.why, `Ton code : ${l.code}`, `${l.cta.label} : ${l.cta.href}`, l.detail, "—", l.footer, EDITOR_LINE];
  if (lab) parts.unshift(LAB_NOTE_LOGIN);
  return parts.join("\n\n");
}
