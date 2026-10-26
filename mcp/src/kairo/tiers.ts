/**
 * Champs TIERS en ligne (intitulé, entreprise, lieu, raison de la note…) : ils viennent d'un site
 * scrapé ou d'un modèle qui a lu l'annonce, et finissent dans le texte rendu au modèle du client,
 * dans une consigne de prompt ou dans une question de confirmation. Un saut de ligne, une clôture
 * de bloc ou un guillemet français y fabriqueraient une « phrase » qui n'est pas de l'employeur
 * (injection d'instructions, audit sécurité S4). Une ligne, sans caractère de contrôle, sans
 * backtick ni guillemet français, bornée.
 */
// biome-ignore lint/suspicious/noControlCharactersInRegex: retirer les caract\u00e8res de contr\u00f4le est le but m\u00eame
const BREAKING = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g;

export function inline(value: unknown, max = 200): string {
  if (typeof value !== "string") return "";
  const flat = value
    .replace(BREAKING, " ")
    .replace(/[`«»]/g, "'")
    .replace(/\s{2,}/g, " ")
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}
