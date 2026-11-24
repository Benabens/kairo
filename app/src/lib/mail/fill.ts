/**
 * Remplit un gabarit d'e-mail généré par `emails/` (`npm run build`) : `{{nom}}` reçoit la valeur
 * échappée pour le HTML, `{{nom_html}}` du HTML déjà rendu. Un emplacement sans valeur est une
 * erreur : un e-mail ne part jamais avec une accolade visible. Même contrat que
 * `scraper/notify/render.py` et `sentinelle/src/templates.ts`.
 */
const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" };

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

export function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const value = values[key];
    if (value === undefined) throw new Error(`gabarit d'e-mail : emplacement sans valeur « ${key} »`);
    return key.endsWith("_html") ? value : escapeHtml(value);
  });
}
