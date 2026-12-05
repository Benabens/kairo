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

/**
 * E-mails du compte et de l'abonnement (chantier compte-legal, 05/12/2026), envoyés par l'app :
 * bienvenue (fin de l'accueil), webhook Stripe (renouvellement, paiement refusé, résiliation prévue,
 * fin de l'abonnement) et suppression du compte. Même forme que les autres : titre, pourquoi, détail,
 * au plus UN bouton (`url` = emplacement de son lien ; null = aucun bouton), pied court.
 */
export const ACCOUNT = {
  welcome: {
    subject: "Bienvenue dans Kairo",
    preheader: "Ton compte est prêt. Kairo note les offres pour toi et te dit lesquelles valent ta candidature.",
    title: "Bienvenue dans Kairo",
    why: "Ton compte est prêt : Kairo lit les offres de stage et d'emploi, les note selon ton profil et garde les meilleures pour toi.",
    facts: [] as Array<[string, string]>,
    detail:
      "Les premières notes arrivent dans l'heure. Commence par Aujourd'hui : ce qui mérite ton attention s'y trouve, le reste attend dans l'Inbox. Ton profil se règle à tout moment dans Réglages.",
    cta: "Ouvrir Kairo",
    url: "app_url",
    footer: "Une question, une idée ? Réponds à cet e-mail : il arrive directement chez nous.",
  },
  invoice: {
    subject: "Ton paiement Kairo Pro est reçu",
    preheader: "{{charged}} débités le {{date}}. Prochaine échéance le {{next}}.",
    title: "Paiement reçu",
    why: "Ton abonnement Kairo Pro continue. Voici le détail de ce paiement.",
    facts: [
      ["Formule", "{{plan}}"],
      ["Montant", "{{charged}}"],
      ["Date", "{{date}}"],
      ["Prochaine échéance", "{{next}}"],
    ] as Array<[string, string]>,
    detail: "La facture se télécharge depuis le bouton ci-dessous. {{vat}}.",
    cta: "Voir la facture",
    url: "invoice_url",
    footer: "{{editor}}",
  },
  paymentFailed: {
    subject: "Ton paiement Kairo Pro n'est pas passé",
    preheader: "Mets ta carte à jour pour garder ton accès. Rien n'est perdu.",
    title: "Ton paiement n'est pas passé",
    why: "Ta banque a refusé le prélèvement de {{charged}} pour Kairo Pro.",
    facts: [] as Array<[string, string]>,
    detail:
      "Le paiement sera retenté automatiquement dans les prochains jours. Pour garder ton accès, mets ta carte à jour maintenant : tes candidatures et tes réglages ne bougent pas en attendant.",
    cta: "Mettre à jour ma carte",
    url: "card_url",
    footer: "Ta carte est la bonne et tu ne comprends pas le refus ? Ta banque saura te dire pourquoi.",
  },
  cancelScheduled: {
    subject: "Ta résiliation est enregistrée",
    preheader: "Kairo Pro reste ouvert jusqu'au {{end}}. Plus aucun prélèvement ensuite.",
    title: "Kairo Pro s'arrête le {{end}}",
    why: "Tu as résilié ton abonnement. Aucun prélèvement ne suivra.",
    facts: [] as Array<[string, string]>,
    detail:
      "Tu gardes tout Kairo jusqu'au {{end}}. Ensuite, tes candidatures, ton Réseau et tes réglages restent conservés : tu les retrouves si tu reviens. Changé d'avis ? Reprends ton abonnement en un clic, sans nouveau paiement d'ici là.",
    cta: "Reprendre l'abonnement",
    url: "manage_url",
    footer: "Tu peux aussi exporter tes données ou supprimer ton compte depuis Réglages › Compte & abonnement.",
  },
  ended: {
    subject: "Ton abonnement Kairo Pro est terminé",
    preheader: "Tes données sont conservées. Réabonne-toi pour tout retrouver.",
    title: "Kairo Pro est terminé",
    why: "Ton abonnement a pris fin le {{end}} : Kairo ne note plus de nouvelles offres pour toi.",
    facts: [] as Array<[string, string]>,
    detail:
      "Tes candidatures, ton Réseau et tes réglages restent conservés. Réabonne-toi pour reprendre là où tu t'étais arrêté, ou exporte tes données depuis la page d'abonnement.",
    cta: "Me réabonner",
    url: "subscribe_url",
    footer: "Tu veux que tout soit effacé ? La suppression du compte se fait depuis la même page.",
  },
  deleted: {
    subject: "Ton compte Kairo est supprimé",
    preheader: "Ton compte et tes données sont effacés. Aucun prélèvement ne suivra.",
    title: "Ton compte est supprimé",
    why: "Comme tu l'as demandé le {{date}}, ton compte Kairo et ses données ont été effacés.",
    facts: [] as Array<[string, string]>,
    detail:
      "Ton abonnement est résilié et ta carte n'est plus enregistrée. Tes candidatures, ton Réseau, tes fichiers et tes réglages sont effacés, et l'accès de Kairo à Gmail est retiré. Les sauvegardes chiffrées s'effacent d'elles-mêmes sous 14 jours ; les factures déjà émises restent conservées, comme la loi l'exige.",
    cta: null,
    url: null,
    footer: "Tu n'as pas demandé cette suppression ? Écris-nous tout de suite à {{contact}}.",
  },
} as const;

export type AccountKey = keyof typeof ACCOUNT;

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
