/**
 * Réseau › Chemins — brouillon d'un message court (20/10/2026). Logique pure, sans IA.
 *
 * Kairo n'envoie rien : il propose à qui écrire et un brouillon que la personne relit,
 * corrige et envoie elle-même. Le brouillon ne contient que ce que la recherche a prouvé
 * (le lien, une rencontre, une affinité, l'entreprise, l'intitulé de l'offre) : aucun
 * chiffre, aucune date, aucun fait ajouté. Formules non genrées (« on s'était parlé »,
 * « on a l'EPFL en commun ») : le prénom ne dit rien de la personne.
 *
 * À qui : la première personne du chemin, celle que tu connais. Au 1er degré on lui demande
 * un quart d'heure ; au-delà, de faire le lien avec la suivante.
 */
import type { CompanyPath, PathPerson } from "./paths";
import { MET_PREPOSITION } from "./relations";
import type { ApplicationStatus } from "../types";

export interface DraftContext {
  /** L'entreprise telle que la personne la nomme (celle de l'offre ou de la recherche). */
  company: string;
  offerTitle: string | null;
  /** « entretien » : candidature en entretien ; « candidature » : une offre suivie ou à envoyer ; null : simple recherche. */
  stage: "entretien" | "candidature" | null;
  /** Vouvoiement ; par défaut selon le lien (carnet seul, simple connaissance). */
  formal?: boolean;
}

export interface Draft {
  to: PathPerson;
  formal: boolean;
  text: string;
}

const firstNameOf = (p: PathPerson) => p.firstName?.trim() || (p.nameKnown ? p.name.split(/\s+/)[0] : "");

/** Vouvoiement par défaut : le lien le plus faible, et aucun mot de toi sur la personne. */
export function defaultFormal(path: CompanyPath): boolean {
  const kind = path.people[0].proof.kind;
  return path.warmth === 1 && (kind.startsWith("import_") || path.people[0].how === "connaissance");
}

/** « On s'était parlé au forum EPFL » : la rencontre notée, sans le « rencontré·e ». */
function recall(p: PathPerson, formal: boolean): string | null {
  if (p.proof.kind === "import_linkedin") return formal ? "Nous sommes en contact sur LinkedIn" : "On est en contact sur LinkedIn";
  if (p.proof.kind === "rencontre") {
    const where = p.how.replace(/^rencontré·e\s*:?\s*/, "").trim();
    if (!where) return null;
    // « au forum EPFL » se lit tel quel ; un lieu sans préposition (« interview SHS ») ne se rappelle pas.
    if (!MET_PREPOSITION.test(where)) return null;
    return formal ? `Nous nous étions parlé ${where}` : `On s'était parlé ${where}`;
  }
  return null;
}

/** « l'EPFL » / « Jane Street » : l'article seulement devant un sigle d'école, sans deviner le genre ailleurs. */
function shared(path: CompanyPath, formal: boolean): string | null {
  if (path.degree !== 1) return null;
  const a = path.affinities.find((x) => x.kind === "ecole" || x.kind === "employeur" || x.kind === "club");
  if (!a) return null;
  const name = a.phrase.replace(/^passé·e par /, "").replace(/, comme toi$/, "");
  const withArticle = a.kind === "ecole" && /^[A-ZÉ]{2,}$/.test(name) ? `l'${name}` : name;
  return formal ? `nous avons ${withArticle} en commun` : `on a ${withArticle} en commun`;
}

function situation(ctx: DraftContext): string {
  const post = ctx.offerTitle?.trim() ? `, pour le poste « ${ctx.offerTitle.trim()} »` : "";
  if (ctx.stage === "entretien") return `J'ai bientôt un entretien chez ${ctx.company}${post}.`;
  if (ctx.stage === "candidature") return `Je postule chez ${ctx.company}${post}.`;
  return ctx.offerTitle?.trim() ? `Je m'intéresse au poste « ${ctx.offerTitle.trim()} » chez ${ctx.company}` : `Je m'intéresse à ${ctx.company}`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function draftMessage(path: CompanyPath, ctx: DraftContext): Draft {
  const to = path.people[0];
  const formal = ctx.formal ?? defaultFormal(path);
  const name = firstNameOf(to);
  const hello = formal ? `Bonjour${name ? ` ${name}` : ""},` : `Salut${name ? ` ${name}` : ""},`;
  const bye = formal ? "Merci d'avance," : "Merci !";

  const opening = [recall(to, formal), shared(path, formal)].filter((s): s is string => Boolean(s));
  const intro = opening.length ? `${cap(opening.join(", et "))}. ` : "";
  const where = situation(ctx);

  let ask: string;
  const next = path.people[1];
  if (next) {
    const who = firstNameOf(next) || next.name;
    const at = path.people.length === 2 && path.end.relation === "current" ? `${who} travaille là-bas` : `${who} pourrait m'aider à joindre quelqu'un chez ${ctx.company}`;
    ask = formal ? `${at} : pourriez-vous nous mettre en relation ?` : `${at} : est-ce que tu pourrais nous mettre en relation ?`;
  } else if (path.end.relation === "knows_someone") {
    ask = formal
      ? `Vous connaissez quelqu'un chez ${ctx.company} : pourriez-vous nous mettre en relation ?`
      : `Tu connais quelqu'un chez ${ctx.company} : est-ce que tu pourrais nous mettre en relation ?`;
  } else if (ctx.stage === "entretien") {
    ask = formal
      ? "Auriez-vous un quart d'heure cette semaine pour me parler de l'équipe ?"
      : "Tu aurais un quart d'heure cette semaine pour me parler de l'équipe ?";
  } else {
    ask = formal
      ? "auriez-vous un quart d'heure pour me parler de votre expérience là-bas ?"
      : "tu aurais un quart d'heure pour me parler de ton expérience là-bas ?";
  }

  // « Je m'intéresse à X : auriez-vous… » se lit d'un trait ; sinon deux phrases.
  const body = where.endsWith(".") ? `${where} ${cap(ask)}` : `${where} : ${ask.charAt(0).toLowerCase()}${ask.slice(1)}`;
  return { to, formal, text: `${hello}\n${intro}${body}\n${bye}` };
}

/** L'étape dite dans le brouillon, d'après la candidature : jamais « je postule » avant d'avoir postulé. */
export function draftStage(status: ApplicationStatus | null | undefined): DraftContext["stage"] {
  if (status === "interview") return "entretien";
  if (status === "applied" || status === "followed_up" || status === "replied") return "candidature";
  return null;
}
