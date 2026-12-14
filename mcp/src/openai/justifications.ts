/**
 * Justification de chaque annotation pour le portail d'OpenAI (`justification_required`, lu le 24/11 sur
 * developers.openai.com/plugins/deploy/submission-errors). En anglais : le portail et les relecteurs le sont.
 *
 * Une lecture reçoit la justification commune ; chaque ÉCRITURE porte la sienne, rangée selon son
 * `destructiveHint` (règle d'OpenAI : suppression, écrasement, annulation, révocation = destructif, même
 * annulable ; un ajout pur = non destructif). `openai.test.mts` refuse un outil d'écriture sans
 * justification, ou rangé du mauvais côté de son annotation. Générées dans `mcp/openai/annotations.md`
 * par `npm run openai:package`.
 */

export const READ_ONLY_WHY =
  "Reads the signed-in user's own Kairo account (offers, pipeline, deadlines, interviews, contacts, CV) and changes nothing.";

export const CLOSED_WORLD_WHY =
  "Acts only inside the signed-in user's private Kairo account; it never publishes, sends or contacts anyone outside it.";

/** Écritures purement additives : `destructiveHint: false`. */
export const ADDITIVE_WRITES: Record<string, string> = {
  ajouter_au_cours: "Appends a dated addition under the user's own course notes on a topic; the course itself is never rewritten.",
  ajouter_a_la_ligne: "Appends source material to one line of the user's CV workspace; existing content is never replaced.",
  ajouter_capture: "Adds a new capture card to the user's network inbox; nothing existing is modified.",
  ajouter_contact: "Creates a new contact card in the user's network; existing contacts are never modified.",
  ajouter_exercices: "Appends exercises to a logged interview; existing exercises are kept and duplicates are skipped.",
  ajouter_offre: "Adds a job posting to the user's wishlist (creating a private offer if unknown); nothing existing is overwritten.",
  ajouter_reponse: "Stores the user's answer to an exercise as a new entry; earlier answers are kept.",
  ajouter_veille: "Saves a new skill-watch card (a post or a roadmap) in the user's account; nothing existing is modified.",
  ajouter_wishlist: "Adds an offer to the wishlist column; no effect if the offer is already tracked.",
  demande_jury: "Submits a new request to the CV review; corrections arrive as proposals the user decides on later.",
  importer_transcription:
    "Adds an interview transcript the user provides, with its questions as new exercises; nothing existing is modified and duplicates are skipped.",
  mettre_de_cote: "Marks an untracked offer as set aside by creating a new row; tracked applications are refused, nothing is deleted.",
  noter_candidature: "Appends a dated note to an application's timeline; existing notes are never edited or removed.",
  noter_echange: "Appends a note about an exchange with a contact; existing notes are kept.",
  noter_reponse: "Records one practice review in the user's training log; earlier reviews are kept.",
  recandidater_wishlist: "Adds offers from a company that declined the user to the wishlist; already tracked offers are untouched.",
};

/** Écritures qui remplacent, retirent ou annulent : `destructiveHint: true`. */
export const DESTRUCTIVE_WRITES: Record<string, string> = {
  ajouter_entretien: "When attached to an application, logging an interview moves the card to a new stage and closes related deadlines.",
  annuler: "Undoes an earlier write: restores previous values and removes what that write added.",
  annuler_corrections_cv:
    "Reverts the CV corrections last applied to the user's base CV: each line goes back to its previous state (lines edited since are kept).",
  appliquer_courrier:
    "Processes a matched e-mail like the app's buttons (attach to an application, create the application found, or ignore): can change an application's stage.",
  appliquer_corrections_cv:
    "Applies the CV corrections the user kept to their base CV, replacing lines (removed lines leave the current CV).",
  changer_etape: "Changes an application's stage, overwriting the previous stage (kept in the timeline).",
  changer_etape_lot: "Changes the stage of several applications at once, overwriting their previous stages.",
  creer_sujet: "Creates a skill or project topic in the user's account; if it already exists, it can change its type (skill or project).",
  decider_jury: "Records the user's decisions on CV corrections; a decision can replace or cancel an earlier one.",
  detacher_entretien: "Removes the link between an interview and an application.",
  relier_sujet: "Adds a skill or project to the user's practice questions, or removes it from them (undo token kept 7 days).",
  ecrire_cours: "Writes the user's own course notes on a topic; mode `remplacer` rewrites the whole course (undo token kept 7 days).",
  ecarter_courrier: "Dismisses an e-mail match so it no longer appears in the list to verify.",
  lancer_jury: "Starts a new CV review for an offer, replacing the previous review result.",
  lier_contact: "Links a contact to a company; re-qualifying a link replaces its previous type.",
  marquer_candidate: "Creates the card if needed and moves it to Applied, overwriting its previous stage.",
  mettre_a_jour_entretien: "Updates an interview's result and short fields, replacing the previous values.",
  modifier_contact: "Edits fields of a contact card, replacing the previous values.",
  modifier_veille: "Edits a skill-watch card; a list given replaces the previous list.",
  noter_preparation: "Saves preparation notes for a company and round; an existing entry for the same round is updated in place.",
  pdf_cv_adapte: "Renders the adapted CV as a PDF, replacing the previously rendered PDF for that offer.",
  preparer_candidature:
    "Prepares a draft application file; the current draft is replaced (a copy is kept). Nothing is ever sent to the employer.",
  rattacher_entretien: "Attaches an interview to an application, recomputing the card's stage and next action.",
  regle_entreprise: "Declares a per-account rule for a company (blocked, limit reached, wait until a date), replacing any previous rule.",
  retirer_du_pipeline: "Deletes an application card from the pipeline.",
  retirer_veille: "Deletes a skill-watch card.",
};

/** Outils qui sortent du compte : `openWorldHint: true`. */
export const OPEN_WORLD: Record<string, string> = {
  ajouter_veille:
    "When the user gives `image_url`, Kairo downloads that public image (read only, 4 MB at most) to keep it on the private card; nothing is posted or sent.",
  modifier_veille:
    "When the user gives a new `image_url`, Kairo downloads that public image (read only, 4 MB at most) to keep it on the private card; nothing is posted or sent.",
  preparer_candidature:
    "Kairo's preparation worker later reads the employer's public application form (read only) to draft answers; nothing is submitted.",
};

export interface Annotated {
  name: string;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean };
}

export interface Justification {
  readOnlyHint: string;
  destructiveHint: string;
  openWorldHint: string;
}

/** Justification des trois annotations d'un outil ; jette si une écriture n'est pas justifiée du bon côté. */
export function justify(tool: Annotated): Justification {
  const a = tool.annotations;
  const openWorldHint = a.openWorldHint ? OPEN_WORLD[tool.name] : CLOSED_WORLD_WHY;
  if (!openWorldHint) throw new Error(`${tool.name} : openWorldHint vrai sans justification (OPEN_WORLD)`);
  if (a.readOnlyHint) {
    return { readOnlyHint: READ_ONLY_WHY, destructiveHint: "Read-only: it cannot delete or overwrite anything.", openWorldHint };
  }
  const why = a.destructiveHint ? DESTRUCTIVE_WRITES[tool.name] : ADDITIVE_WRITES[tool.name];
  if (!why) {
    throw new Error(`${tool.name} : écriture ${a.destructiveHint ? "destructive" : "additive"} sans justification`);
  }
  return {
    readOnlyHint: "Writes to the user's Kairo account, only on the user's request (a preview and confirmation come first by default).",
    destructiveHint: why,
    openWorldHint,
  };
}
