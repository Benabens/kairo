/**
 * Ce que la page de connexion affiche quand l'envoi du lien échoue. Jamais le texte brut
 * de Supabase : il est en anglais, parfois vide — un refus de la base (inscriptions
 * fermées) remonte du client d'authentification comme l'erreur « {} » — et il n'a pas à
 * décrire l'intérieur du service à un inconnu.
 */
export interface AuthFailure {
  status?: number;
  code?: string;
}

export const SIGNUP_CLOSED = "Les inscriptions ne sont pas encore ouvertes.";

/**
 * Messages de `/login?error=…`, posés par les retours de connexion (`/auth/verify`, `/auth/callback`,
 * middleware). `used` / `invalid` / `rate` / `unavailable` : le lien de l'e-mail (lib/auth-link.ts) —
 * la page ouvre alors directement « Entrer le code reçu ».
 */
export const LOGIN_URL_ERRORS: Record<string, string> = {
  forbidden: "Ce compte n'est pas autorisé sur ce Kairo.",
  used: "Ce lien a déjà été utilisé (souvent par l'antivirus de ta messagerie) ou a expiré. Entre le code du dernier e-mail reçu, ou demande un nouveau lien.",
  invalid: "Ce lien est incomplet ou invalide. Entre le code reçu par e-mail, ou demande un nouveau lien.",
  rate: "Trop de tentatives de connexion. Attends quelques minutes, puis entre le code reçu ou demande un nouveau lien.",
  unavailable: "Le service de connexion ne répond pas pour l'instant. Rouvre le lien dans un instant, ou entre le code reçu.",
  session: "Session expirée ou invalide — reconnecte-toi.",
  network:
    "Le service de connexion ne répond pas pour l'instant. Ta session est conservée : recharge la page dans un instant.",
  oauth: "Connexion Google refusée ou annulée — réessaie, ou demande un lien par email.",
};

/** Erreurs de lien après lesquelles la page de connexion ouvre d'abord le code. */
export const LINK_ERRORS = new Set(["used", "invalid", "rate", "unavailable"]);
export const CAPTCHA_PENDING = "La vérification anti-robot n'est pas terminée. Attends un instant et réessaie.";

export function magicLinkErrorMessage(error: AuthFailure, signupOpen: boolean): string {
  const code = error.code ?? "";
  if (error.status === 429 || code.includes("rate_limit")) {
    return "Trop de demandes. Attends une minute avant de redemander un lien.";
  }
  if (code === "captcha_failed") return "La vérification anti-robot a échoué. Recharge la page et réessaie.";
  if (code === "otp_disabled" || code === "signup_disabled") return SIGNUP_CLOSED;
  if (code === "validation_failed" || code === "email_address_invalid") {
    return "Cette adresse e-mail n'est pas valide.";
  }
  // Le reste : le service ne répond pas, ou la base a refusé de créer le compte.
  return signupOpen
    ? "Le lien n'a pas pu être envoyé. Si tu n'as pas encore de compte, les inscriptions sont peut-être fermées pour le moment ; sinon réessaie dans un instant."
    : "Le lien n'a pas pu être envoyé. Réessaie dans un instant.";
}
