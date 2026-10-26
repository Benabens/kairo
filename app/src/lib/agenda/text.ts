/**
 * Comparer des mots du bilan sans dépendre de la façon de les taper : casse, accents, tirets
 * (– — ‐ −), apostrophes (’ ʼ), espaces (insécables comprises). Sert à retrouver une citation
 * dans le texte collé, et à lire une date ou une heure.
 */
export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[‐-―−]/g, "-")
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[  \s]+/g, " ")
    .trim();
}

/** Une adresse web qu'on peut ouvrir (http ou https, sans espace). */
export function isWebLink(s: string | null | undefined): s is string {
  return !!s && /^https?:\/\/\S+$/i.test(s);
}
