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
