/**
 * Formes du `structuredContent` des outils, côté vue. Miroir écrit à la main des `output` Zod
 * des outils (`src/capabilities/tools/*.ts`) : le bundle de la vue n'embarque ni Zod ni le code
 * serveur. La dérive est attrapée par `src/apps/render.test.mts`, qui nourrit chaque vue avec la
 * sortie RÉELLE de son outil sur les fixtures.
 */

export interface OfferSummary {
  id: string;
  titre: string;
  entreprise: string;
  lieu: string;
  teletravail: boolean;
  type: string;
  score: number | null;
  raison_score: string;
  echeance: string | null;
  lien: string;
}

export interface DeadlineItem extends OfferSummary {
  echeance: string;
  jours_restants: number;
}

export interface OfferDetail extends OfferSummary {
  evenement: { debut: string | null; fin: string | null } | null;
  description: string | null;
  salaire: { min: number | null; max: number | null; devise: string | null } | null;
  source: string;
  publiee_le: string | null;
  statut_annonce: "ouverte" | "expiree";
  expiration: { raison: string | null; constate_le: string | null } | null;
  eligibilite: {
    verdict: "ok" | "a_risque" | "hors_cible";
    libelle: string;
    verifie_le: string | null;
    points: { exigence: string; statut: string; niveau: string; citation: string; note: string }[];
  } | null;
}

export interface Application {
  id: string;
  statut: string;
  reponse: "oui" | "non" | "en_attente";
  candidate_le: string | null;
  dernier_contact_le: string | null;
  prochaine_echeance: string | null;
  notes: string | null;
  offre: { id: string; titre: string; entreprise: string; lieu: string; lien: string } | null;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isSummary(v: unknown): v is OfferSummary {
  return isObj(v) && typeof v.id === "string" && typeof v.titre === "string" && typeof v.entreprise === "string";
}

/** Liste d'offres de `meilleures_offres` (`offres`) ou de `chercher` (`resultats`). */
export function parseOfferList(sc: unknown): { tool: "meilleures_offres" | "chercher"; offres: OfferSummary[] } | null {
  if (!isObj(sc)) return null;
  if (Array.isArray(sc.offres)) return { tool: "meilleures_offres", offres: sc.offres.filter(isSummary) };
  if (Array.isArray(sc.resultats)) return { tool: "chercher", offres: sc.resultats.filter(isSummary) };
  return null;
}

export function parseDeadlines(sc: unknown): DeadlineItem[] | null {
  if (!isObj(sc) || !Array.isArray(sc.echeances)) return null;
  return sc.echeances.filter(
    (e): e is DeadlineItem => isObj(e) && isSummary(e) && typeof e.echeance === "string" && typeof e.jours_restants === "number",
  );
}

export function parseOffer(sc: unknown): OfferDetail | null {
  return isObj(sc) && isSummary(sc) && typeof sc.statut_annonce === "string" ? (sc as unknown as OfferDetail) : null;
}

export function parseApplications(sc: unknown): Application[] | null {
  if (!isObj(sc) || !Array.isArray(sc.candidatures)) return null;
  return sc.candidatures.filter((c): c is Application => isObj(c) && typeof c.id === "string" && typeof c.statut === "string");
}

export interface InterviewSummary {
  id: string;
  entreprise: string;
  poste: string | null;
  type: string;
  date: string;
  plateforme: string | null;
  langage: string | null;
  duree_minutes: number | null;
  resultat: string;
  retenu: string | null;
  exercices: number;
}

export interface InterviewDetail extends InterviewSummary {
  liste_exercices: {
    titre: string;
    difficulte: string | null;
    temps_limite_minutes: number | null;
    pieges: string[];
    a_retravailler: string[];
    entrainement: { essais: number; dernier_statut: string | null };
  }[];
}

function isInterview(v: unknown): v is InterviewSummary {
  return isObj(v) && typeof v.id === "string" && typeof v.entreprise === "string" && typeof v.resultat === "string";
}

/** Sortie de l'outil `entretiens`. */
export function parseInterviews(sc: unknown): { disponible: boolean; entretiens: InterviewSummary[] } | null {
  if (!isObj(sc) || !Array.isArray(sc.entretiens)) return null;
  return { disponible: sc.disponible !== false, entretiens: sc.entretiens.filter(isInterview) };
}

/** Sortie de l'outil `entretien`. */
export function parseInterviewDetail(sc: unknown): InterviewDetail | null {
  return isInterview(sc) && Array.isArray((sc as unknown as Record<string, unknown>).liste_exercices) ? (sc as InterviewDetail) : null;
}
