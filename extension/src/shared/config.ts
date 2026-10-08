/** Valeurs posées au build (build.mjs) : jamais lues ailleurs que dans le service worker et le panneau. */
declare const __KAIRO_API_BASE__: string;
declare const __KAIRO_VERSION__: string;
declare const __KAIRO_EMAIL_CODE__: boolean;

/** Seul hôte de Kairo auquel l'extension parle (spec § 10). */
export const API_BASE: string = __KAIRO_API_BASE__;
export const VERSION: string = __KAIRO_VERSION__;
/**
 * Connexion par code reçu par e-mail (spec § 12.1) : gardée, ÉTEINTE. Depuis le 09/10
 * l'extension s'appaire depuis l'app. `KAIRO_EMAIL_CODE=1` au build la rallume — avec le
 * réglage `COPILOT_LOGIN.emailCode` côté serveur.
 */
export const EMAIL_CODE_LOGIN: boolean = __KAIRO_EMAIL_CODE__;
