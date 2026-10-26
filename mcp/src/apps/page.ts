/**
 * Gabarit d'une vue MCP App : un document HTML5 autonome (CSS et JS en ligne, aucune ressource
 * externe). La CSP posée ici redit, en défense en profondeur, celle que l'hôte DOIT appliquer
 * (`ui.csp` vide → défaut restrictif de la spec) : aucune connexion, aucune ressource distante,
 * pas de formulaire ni de `<base>`. Elle ne peut que restreindre, jamais élargir, celle de l'hôte.
 */

export const VIEW_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data:",
  // Polices que l'hôte peut fournir (`hostContext.styles.css.fonts`) ; rien d'autre ne sort.
  "font-src data: https:",
  "connect-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** Empêche un `</script>` / `</style>` d'un bundle de fermer sa balise trop tôt. */
export function inlineSafe(code: string, tag: "script" | "style"): string {
  return code.replace(new RegExp(`</(${tag})`, "gi"), "<\\/$1");
}

export function viewDocument(opts: { title: string; css: string; js: string }): string {
  const title = opts.title.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return [
    "<!doctype html>",
    '<html lang="fr" data-theme="dark">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="dark light">',
    `<meta http-equiv="Content-Security-Policy" content="${VIEW_CSP}">`,
    `<title>${title}</title>`,
    `<style>${inlineSafe(opts.css, "style")}</style>`,
    "</head>",
    "<body>",
    '<main id="app" class="view"></main>',
    `<script>${inlineSafe(opts.js, "script")}</script>`,
    "</body>",
    "</html>",
  ].join("\n");
}
