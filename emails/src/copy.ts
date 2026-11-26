/**
 * Tous les textes des e-mails (relus avec la skill ux-copy) : tutoiement, une phrase « pourquoi »,
 * une action, zéro jargon, zéro identifiant, zéro emoji. `{{nom}}` = emplacement rempli par le code qui
 * envoie (échappé par lui, sauf les noms en `_html`) ; `{{ .Token }}` & co. = variables de Supabase.
 */

export const AUTH = {
  login: {
    file: "magic_link.html",
    type: "email",
    subject: "Ton code Kairo : {{ .Token }}",
    preheader: "Valable une heure, une seule fois. Tu n'as rien demandé ? Ignore cet e-mail.",
    title: "Ton code de connexion",
    why: "Tu as demandé à te connecter à Kairo avec cette adresse.",
    cta: "Se connecter à Kairo",
    detail:
      "Tape ce code sur la page de connexion, ou utilise le bouton depuis cet appareil. L'un ou l'autre marche une heure, une seule fois.",
    footer: "Tu n'as rien demandé ? Ignore cet e-mail : sans ce code, personne ne peut entrer.",
    code: true,
  },
  signup: {
    file: "confirmation.html",
    type: "email",
    subject: "Ton code Kairo : {{ .Token }}",
    preheader: "Valable une heure, une seule fois. Tu n'as rien demandé ? Ignore cet e-mail.",
    title: "Ton code pour créer ton compte",
    why: "Tu as demandé à créer un compte Kairo avec cette adresse.",
    cta: "Créer mon compte",
    detail:
      "Tape ce code sur la page de connexion, ou utilise le bouton depuis cet appareil. L'un ou l'autre marche une heure, une seule fois.",
    footer: "Tu n'as rien demandé ? Ignore cet e-mail : aucun compte n'est ouvert sans ce code.",
    code: true,
  },
  invite: {
    file: "invite.html",
    type: "invite",
    subject: "Ton invitation à Kairo",
    preheader: "Un compte Kairo t'attend. Le lien marche une heure, une seule fois.",
    title: "Ton invitation à Kairo",
    why: "Un compte Kairo t'attend à cette adresse : accepte l'invitation pour entrer.",
    cta: "Accepter l'invitation",
    detail:
      "Le lien marche une heure, une seule fois. S'il a expiré, demande un code sur la page de connexion de Kairo avec cette adresse.",
    footer: "Tu ne t'attendais pas à cette invitation ? Ignore cet e-mail.",
    code: false,
  },
} as const;

export type AuthKey = keyof typeof AUTH;

/** Le lien de l'e-mail : la page à bouton, jamais le `/verify` de Supabase (docs/lien-scanner). */
export const authLink = (type: string) => `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=${type}`;

export const RECEIPT = {
  subject: "Ton reçu Kairo Pro",
  preheader: "Kairo Pro est actif : {{price}}, prochaine échéance le {{next}}.",
  title: "Kairo Pro est actif",
  why: "Merci. Voici ton reçu : garde cet e-mail, il fait foi de ta commande.",
  facts: [
    ["Formule", "{{plan}}"],
    ["Prix", "{{price}}"],
    ["Débité aujourd'hui", "{{charged}}"],
    ["Prochaine échéance", "{{next}}"],
  ] as Array<[string, string]>,
  billing: "{{billing}}",
  cta: "Gérer mon abonnement",
  legalTitle: "Les conditions de ta commande",
  cancel: "Résilier : à tout moment, depuis Réglages › Compte & abonnement. Kairo Pro reste ouvert jusqu'à la fin de la période payée.",
  withdrawal:
    "Rétractation : sur la page de paiement, tu as accepté les conditions générales, demandé que le service commence tout de suite et reconnu renoncer à ton droit de rétractation de 14 jours.",
  cgv: "Conditions générales de vente",
  cgu: "Conditions d'utilisation",
  contact: "Une question, une réclamation : ",
  editor: "{{editor}}",
};

export const DIGEST = {
  // Objet gardé par Ben au labo (24/11) : celui d'avant, accord compris (`scraper/notify/digest.py`).
  title: "Tes meilleures offres du jour",
  why: "Les nouvelles offres à ton seuil de {{threshold}} ou plus, les mieux notées d'abord.",
  // Quand une offre ferme dans la semaine : elle passe en tête, la phrase le dit.
  whySoon: "Les nouvelles offres à ton seuil de {{threshold}} ou plus, les échéances proches d'abord.",
  soon: "Clôture bientôt",
  best: "Les mieux notées",
  cta: "Voir tout dans l'Inbox",
  footer: "Tu reçois cet e-mail une fois par jour parce que tu l'as activé dans Réglages.",
  settings: "Changer le seuil",
  unsubscribe: "Ne plus le recevoir",
};

export const GMAIL = {
  subject: "Reconnecte Gmail à Kairo",
  preheader: "Courrier ne voit plus ta boîte. Reconnecte-la : Kairo rattrape tout seul la période manquée.",
  title: "Gmail n'est plus connecté",
  why: "L'autorisation que tu as donnée à Kairo pour lire ta boîte Gmail a été retirée ou a expiré.",
  detail:
    "Tant que Gmail n'est pas reconnecté, Courrier ne voit plus les réponses des recruteurs. Dès que tu le reconnectes, Kairo rattrape tout seul la période manquée.",
  cta: "Reconnecter Gmail",
  footer: "Kairo lit ta boîte en lecture seule. Pour arrêter, déconnecte Gmail dans Courrier.",
};

/** E-mails techniques (sentinelle, tâches planifiées) : à Ben seul, expéditeur « Kairo (ops) ». */
export const OPS = {
  footer: "Kairo (ops) · e-mail technique, envoyé au propriétaire seulement.",
};
