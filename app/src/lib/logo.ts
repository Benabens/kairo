/**
 * Logos d'entreprise = initiales sur fond teinté, zéro image (perf).
 * La teinte est dérivée du nom (hash stable) sur une roue de 12 hues,
 * à luminosité/chroma fixes pour rester dans la palette sobre.
 */

const HUES = [15, 40, 70, 100, 130, 160, 190, 220, 250, 280, 310, 340];

function hash(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i++) {
    h = (h * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function companyHue(name: string): number {
  return HUES[hash(name) % HUES.length];
}

/** "Hugging Face" → "HF", "Anthropic" → "AN", "IMC" → "IM". */
export function companyInitials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .split(" ")
    .filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}
