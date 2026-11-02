/**
 * Navigateur intégré d'une application (Outlook, Teams, Instagram…), lu dans le User-Agent.
 *
 * Google refuse la connexion dans ces vues (« 403 disallowed_useragent ») : la personne part chez
 * Google et ne revient jamais (29/10 : un `/authorize` sans aucun `/callback` derrière). La page de
 * connexion le dit AVANT le clic et oriente vers Safari / Chrome ou le lien + code par e-mail.
 * Les vues que Google accepte (SFSafariViewController, Chrome Custom Tabs) portent le User-Agent du
 * vrai navigateur : elles ne sont pas signalées.
 *
 * Indice seulement : le bouton Google reste actif (un faux positif ne doit rien fermer).
 */
const NAMED: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bTeams\//, "Teams"],
  [/Outlook/i, "Outlook"],
  [/FBAN|FBAV|FB_IAB|FBIOS/, "Facebook"],
  [/Instagram/, "Instagram"],
  [/LinkedInApp/, "LinkedIn"],
  [/Snapchat/, "Snapchat"],
  [/musical_ly|BytedanceWebview|TikTok/i, "TikTok"],
  [/WhatsApp/, "WhatsApp"],
  [/MicroMessenger/, "WeChat"],
  [/\bLine\//, "LINE"],
  [/Twitter/, "X"],
];

export interface EmbeddedBrowser {
  /** Nom de l'application quand le User-Agent le dit ; `null` = « une application ». */
  app: string | null;
}

export function embeddedBrowser(ua: string | null | undefined): EmbeddedBrowser | null {
  if (!ua) return null;
  const ios = /\b(iPhone|iPad|iPod)\b/.test(ua);
  const android = /\bAndroid\b/.test(ua);
  // iPad en mode « bureau » : User-Agent de Mac, mais la vue intégrée n'a pas le jeton Safari.
  const macWebKit = /\bMacintosh\b/.test(ua) && /AppleWebKit/.test(ua) && !/Chrome\/|Firefox\//.test(ua);
  if (!ios && !android && !macWebKit) return null;

  const named = NAMED.find(([re]) => re.test(ua));
  // iOS : toute vue WKWebView perd le jeton « Safari/… » que gardent Safari, Chrome (CriOS),
  // Firefox (FxiOS) et Edge (EdgiOS). Android : la WebView système porte « ; wv) ».
  const webview = (ios || macWebKit) ? !/Safari\//.test(ua) : /;\s*wv\)/.test(ua);
  if (named && (ios || android)) return { app: named[1] };
  return webview ? { app: null } : null;
}

export function embeddedBrowserNotice(found: EmbeddedBrowser): string {
  const where = found.app ? `le navigateur intégré de ${found.app}` : "le navigateur intégré d'une application";
  return `Tu es dans ${where} : Google y refuse la connexion. Ouvre cette page dans Safari ou Chrome (menu ⋯ › « Ouvrir dans le navigateur »), ou reçois un lien et un code par e-mail ci-dessous.`;
}
