/**
 * Faut-il poser le script de page dans cet onglet au clic sur l'icône ? Module pur.
 *
 * Les domaines d'ATS déclarés au manifeste reçoivent le script tout seuls. Un formulaire hébergé
 * ailleurs (le site d'un employeur) ne le reçoit qu'à la demande : le clic donne accès à CET
 * onglet (`activeTab`, spec § 12.4), rien de plus, et seulement pour une page https.
 */
import { isAggregator } from "./binding";

/** Motif d'hôte du manifeste (`*.exemple.com`, `www.exemple.com`, `*`) face à un hôte. */
function hostMatches(pattern: string, host: string): boolean {
  if (pattern === "*") return true;
  if (pattern.startsWith("*.")) return host === pattern.slice(2) || host.endsWith(pattern.slice(1));
  return host === pattern;
}

function matchesPattern(url: URL, pattern: string): boolean {
  const m = /^(\*|https?):\/\/([^/]+)(\/.*)$/.exec(pattern);
  if (!m) return false;
  const [, scheme, host, path] = m;
  if (scheme !== "*" && `${scheme}:` !== url.protocol) return false;
  if (!hostMatches(host, url.hostname)) return false;
  const rx = new RegExp(`^${path.split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
  return rx.test(url.pathname + url.search);
}

/** `declared` : les `matches` des scripts de page du manifeste. */
export function needsInjection(url: string | undefined, declared: readonly string[]): boolean {
  let page: URL;
  try {
    page = new URL(url ?? "");
  } catch {
    return false;
  }
  // Jamais sur un agrégateur (LinkedIn, Indeed) : le copilote n'y pose aucun script.
  return page.protocol === "https:" && !isAggregator(page.href) && !declared.some((pattern) => matchesPattern(page, pattern));
}
