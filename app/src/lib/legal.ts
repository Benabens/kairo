/**
 * Pages légales — données partagées (dates, éditeur, hébergeurs, sous-traitants,
 * points à compléter). Les `[À COMPLÉTER PAR BEN]` sont listés dans
 * docs/LEGAL-TODO.md et surlignés hors production. L'adresse du site vient de
 * `siteUrl()` (lib/site-url.ts), jamais d'une constante ici.
 */
export const LEGAL_UPDATED = "2026-12-15";
/** Adresse publique de contact (redirigée vers la boîte de Ben chez Spaceship) ; jamais son adresse personnelle. */
export const CONTACT_EMAIL = "ben@kairocareer.app";
export const PUBLISHER = "Benjamin Abensur";

/** La landing : un autre site, qui renvoie vers ces pages (son nom, pas l'adresse de l'app, qui vient de `siteUrl()`). */
export const LANDING_HOST = "kairocareer.app";

/**
 * Éditeur : Benabens, entreprise individuelle (micro-entreprise), source = vault `projet/Benabens`.
 * Vie privée (décisions de Ben du 08/11 et du 05/12/2026) : le siège déclaré est le domicile familial
 * et ne s'affiche NULLE PART (ni pages, ni e-mails, ni landing). Une adresse de domiciliation est
 * légalement nécessaire (LCEN art. 6-III, C. conso. L221-5) : à faire par Ben (docs/LEGAL-TODO.md).
 * Tant que `address` est null, les pages écrivent `ADDRESS_PENDING` ; une fois la domiciliation
 * obtenue, la poser ici (une seule ligne) et elle s'affiche là où la loi l'exige.
 */
export const EDITOR = {
  brand: "Benabens",
  legalName: "Benabens — Benjamin Abensur EI",
  form: "entrepreneur individuel (micro-entreprise)",
  address: null as string | null,
  siren: "130 707 144",
  siret: "en cours d'attribution",
  ape: "5829C",
  vat: "TVA non applicable, art. 293 B du CGI",
} as const;

/** Ce que les pages écrivent tant que la domiciliation n'est pas posée dans `EDITOR.address`. */
export const ADDRESS_PENDING = "adresse de domiciliation en cours, communiquée sur simple demande à " + CONTACT_EMAIL;
export const ADDRESS_PENDING_EN = "registered business address being set up, available on request at " + CONTACT_EMAIL;

/** L'adresse postale de l'éditeur, ou la mention d'attente : jamais le domicile. */
/** Le SIRET, ou « en cours d'attribution » dans la langue de la page tant qu'il n'a pas ses 14 chiffres. */
/** L'adresse d'un prestataire en anglais : seuls les noms de pays changent. */
export const addressEn = (address: string): string =>
  address.replace(/États-Unis$/, "United States").replace(/Singapour/, "Singapore").replace(/Irlande$/, "Ireland");
export const editorSiret = (lang: "fr" | "en" = "fr"): string =>
  /^\d{14}$/.test(EDITOR.siret.replace(/\s/g, "")) ? EDITOR.siret : lang === "en" ? "being assigned" : EDITOR.siret;
export const editorAddress = (lang: "fr" | "en" = "fr"): string => EDITOR.address ?? (lang === "en" ? ADDRESS_PENDING_EN : ADDRESS_PENDING);

/** Pied des e-mails de vente : éditeur, SIREN, adresse seulement si une domiciliation est posée. */
export const editorLine = (): string => [EDITOR.legalName, EDITOR.address, `SIREN ${EDITOR.siren}`].filter(Boolean).join(" — ");

/**
 * Médiateur de la consommation (art. L. 612-1 du Code de la consommation), exigé de qui vend
 * à des particuliers. `null` tant que l'adhésion de Ben n'est pas confirmée : les mentions et
 * les CGV écrivent alors `MEDIATOR_PENDING` ; une fois rempli ici, elles affichent ses
 * coordonnées. Décision de Ben (09/10/2026) : la vente ouvre sans attendre.
 */
export interface Mediator {
  name: string;
  /** Adresse postale complète. */
  address: string;
  /** Site où le consommateur dépose sa demande (https://…). */
  url: string;
}
export const MEDIATOR = null as Mediator | null;
/** Ce que les pages écrivent en attendant (à retirer en remplissant `MEDIATOR`). */
export const MEDIATOR_PENDING = "adhésion en cours, coordonnées publiées ici dès réception";
/** Version anglaise de `MEDIATOR_PENDING` (pages EN, chantier compte-legal, 05/12/2026). */
export const MEDIATOR_PENDING_EN = "membership in progress; details will be published here as soon as received";

/**
 * Les mentions de vente encore à publier (SIRET, médiateur). Liste vide = tout y est.
 * Pour mémoire seulement — affichée par /api/billing/diag et rappelée par
 * scripts/setup-stripe-live.sh : depuis la décision de Ben du 09/10/2026, elle ne ferme
 * plus le paiement.
 */
export function sellingBlockers(editor: { siret: string } = EDITOR, mediator: Mediator | null = MEDIATOR): string[] {
  const missing: string[] = [];
  if (!/^\d{14}$/.test(editor.siret.replace(/\s/g, ""))) missing.push("SIRET (EDITOR.siret, 14 chiffres)");
  if (!mediator || !mediator.name.trim() || !mediator.address.trim() || !/^https:\/\//.test(mediator.url)) {
    missing.push("médiateur de la consommation (MEDIATOR : nom, adresse, site)");
  }
  return missing;
}

export interface Subprocessor {
  name: string;
  /** Ce que le prestataire fait pour Kairo. */
  role: string;
  /** Données qui lui parviennent. */
  data: string;
  /** Lieu du traitement et garantie de transfert hors UE / Suisse. */
  location: string;
  address: string;
  url: string;
  /** Hébergeur au sens des mentions légales (LCEN). */
  host?: true;
  /** Traduction anglaise de `role` / `data` / `location` (pages EN, chantier compte-legal, 05/12/2026). */
  en: { role: string; data: string; location: string };
}

export const SUBPROCESSORS: readonly Subprocessor[] = [
  {
    name: "Vercel Inc.",
    role: "hébergement de l'application",
    data: "requêtes HTTP, adresse IP, cookies de session, journaux techniques",
    location: "fonctions exécutées à Dublin (Irlande) ; société établie aux États-Unis (clauses contractuelles types, Data Privacy Framework)",
    address: "440 N Barranca Ave #4133, Covina, CA 91723, États-Unis",
    url: "https://vercel.com",
    host: true,
    en: {
      role: "application hosting",
      data: "HTTP requests, IP address, session cookies, technical logs",
      location: "functions run in Dublin (Ireland); company based in the United States (standard contractual clauses, Data Privacy Framework)",
    },
  },
  {
    // Vercel Web Analytics (lib/analytics.ts), sur l'app et sur la landing, qui renvoie ici.
    name: "Vercel Inc. (Web Analytics)",
    role: `mesure d'audience de l'application et du site ${LANDING_HOST}, hébergée par Vercel : des statistiques anonymes et agrégées, sans cookie ni identifiant persistant`,
    data: "page visitée (sans ses paramètres dans l'application), site de provenance, pays, région et ville, type d'appareil, système et navigateur avec leurs versions ; une visite n'est reconnue que par une empreinte de la requête effacée au bout de 24 heures, et n'est rattachée ni à votre compte ni à votre adresse IP",
    location: "société établie aux États-Unis (clauses contractuelles types, Data Privacy Framework)",
    address: "440 N Barranca Ave #4133, Covina, CA 91723, États-Unis",
    url: "https://vercel.com/docs/analytics/privacy-policy",
    en: {
      role: `audience measurement for the application and for ${LANDING_HOST}, hosted by Vercel: anonymous, aggregated statistics, with no cookie and no persistent identifier`,
      data: "page visited (without its parameters within the application), referring site, country, region and city, device type, operating system and browser with their versions; a visit is recognised only by a request fingerprint erased after 24 hours, and is never linked to your account or your IP address",
      location: "company based in the United States (standard contractual clauses, Data Privacy Framework)",
    },
  },
  {
    name: "Supabase Inc.",
    role: "base de données, authentification et stockage de fichiers",
    data: "compte, profil, candidatures, dossiers, contacts du Réseau, captures d'écran des essais de candidature, CV adaptés à une offre (le PDF, avec le nom et les coordonnées que vous écrivez dans son en-tête)",
    location: "AWS, région eu-west-1 (Irlande) ; société établie hors de l'Union européenne (clauses contractuelles types)",
    address: "970 Toa Payoh North #07-04, Singapour 318992",
    url: "https://supabase.com",
    host: true,
    en: {
      role: "database, authentication and file storage",
      data: "account, profile, applications, files, Network contacts, screenshots of application attempts, CVs adapted to a listing (the PDF, with the name and contact details you write in its header)",
      location: "AWS, eu-west-1 region (Ireland); company based outside the European Union (standard contractual clauses)",
    },
  },
  {
    name: "Railway Corp.",
    role: "serveur qui prépare et essaie les dossiers de candidature (Candidater), exécute la notation par l'IA et lit les e-mails reçus à une adresse de suivi",
    data: "dossier de candidature (CV, réponses) et questions du formulaire, le temps de le préparer et de l'essayer ; textes des offres à noter ; un e-mail de recruteur, le temps de sa lecture",
    location: "États-Unis ou Union européenne selon la région du service (clauses contractuelles types)",
    address: "548 Market St PMB 68956, San Francisco, CA 94104, États-Unis",
    url: "https://railway.com",
    en: {
      role: "server that prepares and attempts application files (Apply), runs AI scoring, and reads e-mails received at a tracking address",
      data: "application file (CV, answers) and form questions, for the time it takes to prepare and attempt it; listing text to be scored; a recruiter e-mail, for the time it takes to read it",
      location: "United States or European Union depending on the service's region (standard contractual clauses)",
    },
  },
  {
    name: "Resend (Plus Five Five, Inc.)",
    role: "envoi des e-mails de connexion et des alertes ; réception des e-mails que vous faites suivre à votre adresse de suivi",
    data: "adresse e-mail, contenu de l'e-mail envoyé ; si vous l'activez, les e-mails de recruteurs que vous faites suivre à votre adresse de suivi (reçus et conservés chez Resend selon ses propres durées ; Kairo n'en garde que ce que dit l'article 2)",
    location: "États-Unis (clauses contractuelles types, Data Privacy Framework)",
    address: "2261 Market Street #5039, San Francisco, CA 94114, États-Unis",
    url: "https://resend.com",
    en: {
      role: "sending sign-in e-mails and alerts; receiving e-mails you forward to your tracking address",
      data: "e-mail address, content of the e-mail sent; if you enable it, recruiter e-mails you forward to your tracking address (received and retained at Resend under its own retention periods; Kairo keeps only what section 2 describes)",
      location: "United States (standard contractual clauses, Data Privacy Framework)",
    },
  },
  {
    name: "Anthropic, PBC",
    role: "modèle d'IA Claude : notation des offres, extraction des échéances et des exigences, préparation des dossiers, lecture d'une note de la Capture du Réseau, lecture d'un bilan collé dans les Échéances, lecture des e-mails de recruteurs, propositions de préparation aux entretiens, réponse de référence à une question d'entretien et relecture du CV contre une offre (« Mon CV »)",
    data: "texte des offres, questions des formulaires de candidature, éléments du profil de recherche, du profil candidat et du CV nécessaires à la tâche — jamais les réponses sensibles d'un dossier ; pour la Capture : le texte que vous y collez (peut contenir des données de tiers) et le nom, le poste et les organisations de vos contacts existants ; pour les Échéances : le bilan que vous y collez (entreprises, entretiens, tests, dates), sans rien d'autre de votre compte ; pour le suivi des e-mails : le texte d'un e-mail de recruteur rattaché à une de vos candidatures, ou qui peut annoncer une candidature absente de Kairo (6 000 caractères au plus), son objet, le domaine et le nom affiché de l'expéditeur, et le nom de l'entreprise quand il est connu ; pour « Mon CV » : les lignes de votre CV, ce que vous avez écrit pour la ligne à préparer et les faits de parcours de votre profil candidat (études, emplois, compétences, langues), jamais l'en-tête, vos coordonnées, vos notes ni le PDF ; pour adapter votre CV à une offre : les lignes de votre CV de base, ce que vous avez écrit sur ces lignes, les faits de parcours de votre profil candidat, le texte de l'offre (8 000 caractères au plus) et ce que vous demandez « en plus », sans les notes scolaires, jamais l'en-tête du PDF, vos coordonnées ni le PDF ; pour une réponse de référence que vous demandez : la question telle que vous l'avez notée (énoncé, règles, code fourni) et l'entreprise, le poste et le type de l'entretien, jamais votre réponse, vos notes ni la transcription",
    location: "États-Unis (clauses contractuelles types) ; d'après ses conditions commerciales, pas d'entraînement des modèles sur ces données",
    address: "548 Market Street, PMB 90375, San Francisco, CA 94104, États-Unis",
    url: "https://www.anthropic.com",
    en: {
      role: "Claude AI model: scoring listings, extracting deadlines and requirements, preparing application files, reading a Network Capture note, reading a summary pasted into Deadlines, reading recruiter e-mails, interview-preparation suggestions, the reference answer to an interview question and reviewing your CV against a listing (\"My CV\")",
      data: "listing text, application form questions, elements of the search profile, candidate profile and CV needed for the task — never the sensitive answers of a file; for Capture: the text you paste in (which may contain third-party data) and the name, role and organisations of your existing contacts; for Deadlines: the summary you paste in (companies, interviews, tests, dates), with nothing else from your account; for e-mail tracking: the text of a recruiter e-mail linked to one of your applications, or one that may announce an application missing from Kairo (6,000 characters at most), its subject, the sender's domain and display name, and the company name when known; for \"My CV\": the lines of your CV, what you wrote to prepare the line, and the career facts from your candidate profile (education, jobs, skills, languages), never the header, your contact details, your notes or the PDF; to adapt your CV to a listing: the lines of your base CV, what you wrote on those lines, the career facts from your candidate profile, the listing text (8,000 characters at most) and anything extra you ask for, without school grades, never the PDF header, your contact details or the PDF; for a reference answer you ask for: the question as you recorded it (statement, rules, starter code) and the company, role and type of the interview, never your answer, your notes or the transcript",
      location: "United States (standard contractual clauses); under its commercial terms, no training of its models on this data",
    },
  },
  {
    name: "Google Ireland Limited",
    role: "modèle d'IA Gemini pour la Capture du Réseau ; lecture seule de la boîte Gmail des comptes qui la connectent (API Gmail) ; connexion « Continuer avec Google »",
    data: "pour la connexion : adresse e-mail et identifiant Google ; si vous connectez Gmail : l'autorisation de lecture et les e-mails de recrutement que Kairo y lit ; le texte que vous collez dans la Capture ne lui est pas transmis",
    location: "Union européenne et États-Unis (clauses contractuelles types, Data Privacy Framework)",
    address: "Gordon House, Barrow Street, Dublin 4, Irlande",
    url: "https://ai.google.dev",
    en: {
      role: "Gemini AI model for Network Capture; read-only access to the Gmail inbox of accounts that connect it (Gmail API); \"Continue with Google\" sign-in",
      data: "for sign-in: e-mail address and Google identifier; if you connect Gmail: the read authorisation and the recruiting e-mails Kairo reads there; the text you paste into Capture is not sent to it",
      location: "European Union and United States (standard contractual clauses, Data Privacy Framework)",
    },
  },
  {
    name: "Stripe Payments Europe, Limited",
    role: "paiement du plan Pro, factures, portail de gestion de l'abonnement",
    data: "adresse e-mail, moyen de paiement, historique de facturation — Kairo ne voit jamais le numéro de carte",
    location: "Irlande et États-Unis (clauses contractuelles types, Data Privacy Framework)",
    address: "1 Grand Canal Street Lower, Grand Canal Dock, Dublin, D02 H210, Irlande",
    url: "https://stripe.com/fr",
    en: {
      role: "payment for the Pro plan, invoices, subscription management portal",
      data: "e-mail address, payment method, billing history — Kairo never sees the card number",
      location: "Ireland and United States (standard contractual clauses, Data Privacy Framework)",
    },
  },
  {
    name: "Functional Software, Inc. (Sentry)",
    role: "suivi des erreurs techniques de l'application",
    data: "message et emplacement de l'erreur, page concernée sans ses paramètres, identifiant technique du compte — ni e-mail, ni adresse IP, ni contenu d'un dossier ou d'un profil",
    location: "Union européenne (Francfort) ; société établie aux États-Unis (clauses contractuelles types, Data Privacy Framework)",
    address: "45 Fremont Street, 8th Floor, San Francisco, CA 94105, États-Unis",
    url: "https://sentry.io",
    en: {
      role: "tracking the application's technical errors",
      data: "error message and location, affected page without its parameters, technical account identifier — never an e-mail address, IP address, or the content of a file or profile",
      location: "European Union (Frankfurt); company based in the United States (standard contractual clauses, Data Privacy Framework)",
    },
  },
  {
    name: "GitHub, Inc.",
    role: "conservation des sauvegardes nocturnes de la base de données, pendant 14 jours",
    data: "copie complète de la base, chiffrée avant l'envoi avec une clé que seul l'éditeur détient — GitHub ne peut pas la lire",
    location: "États-Unis (clauses contractuelles types, Data Privacy Framework)",
    address: "88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, États-Unis",
    url: "https://github.com",
    en: {
      role: "retention of nightly database backups, for 14 days",
      data: "full copy of the database, encrypted before sending with a key only the publisher holds — GitHub cannot read it",
      location: "United States (standard contractual clauses, Data Privacy Framework)",
    },
  },
] as const;

export const HOSTS = SUBPROCESSORS.filter((s) => s.host);

/** Points que seul Ben peut renseigner (affichés par <Todo k="…" />). */
export const TODO_KEYS = {
  mediator: "médiateur de la consommation (CM2C ou SMP) : nom, adresse postale, site",
} as const;
export type TodoKey = keyof typeof TODO_KEYS;

/**
 * Pages légales, deux langues (chantier compte-legal, 05/12/2026), comme la landing : l'anglais à
 * `/legal/*` (adresse de toujours : fiche du Chrome Web Store, annuaires MCP, liens déjà envoyés), le
 * français à `/fr/legal/*`. L'app parle français : ses liens (pied, paiement, e-mails) vont au français.
 * Mêmes slugs dans les deux langues ; chaque page renvoie vers sa traduction (en-tête de la mise en page).
 */
const legalPaths = (prefix: "" | "/fr") =>
  ({
    mentions: `${prefix}/legal/mentions`,
    cgv: `${prefix}/legal/cgv`,
    cgu: `${prefix}/legal/cgu`,
    privacy: `${prefix}/legal/confidentialite`,
    cookies: `${prefix}/legal/cookies`,
    /**
     * Confidentialité de l'extension Chrome du copilote (lien de sa fiche du Chrome Web Store) :
     * le copilote est retiré (02/12/2026), la page reste tant que la fiche du Store est en ligne.
     */
    extension: `${prefix}/legal/extension`,
  }) as const;

/** Les pages en français : celles de l'app (interface française). */
export const LEGAL_PATHS = legalPaths("/fr");
/** Les pages en anglais (langue par défaut des pages publiques). */
export const LEGAL_PATHS_EN = legalPaths("");

export const LEGAL_LINKS = [
  { href: LEGAL_PATHS.mentions, label: "Mentions légales" },
  { href: LEGAL_PATHS.cgu, label: "Conditions d'utilisation" },
  { href: LEGAL_PATHS.cgv, label: "CGV" },
  { href: LEGAL_PATHS.privacy, label: "Confidentialité" },
  { href: LEGAL_PATHS.cookies, label: "Cookies" },
  { href: LEGAL_PATHS.extension, label: "Extension Chrome" },
] as const;

export const LEGAL_LINKS_EN = [
  { href: LEGAL_PATHS_EN.mentions, label: "Legal notice" },
  { href: LEGAL_PATHS_EN.cgu, label: "Terms of use" },
  { href: LEGAL_PATHS_EN.cgv, label: "Terms of sale" },
  { href: LEGAL_PATHS_EN.privacy, label: "Privacy" },
  { href: LEGAL_PATHS_EN.cookies, label: "Cookies" },
  { href: LEGAL_PATHS_EN.extension, label: "Chrome extension" },
] as const;

/** La même page dans l'autre langue (`/legal/x` ↔ `/fr/legal/x`). */
export function legalCounterpart(pathname: string): string {
  return pathname.startsWith("/fr/legal") ? pathname.slice(3) : pathname.startsWith("/legal") ? `/fr${pathname}` : pathname;
}

/**
 * Texte de la case à cocher du paiement (Stripe Checkout, Markdown limité aux liens).
 * Trois engagements distincts : CGV, exécution immédiate, perte du droit de rétractation.
 */
export function checkoutConsentText(site: string): string {
  return (
    `J'accepte les [conditions générales de vente](${site}${LEGAL_PATHS.cgv}) et les ` +
    `[conditions d'utilisation](${site}${LEGAL_PATHS.cgu}) de Kairo. Je demande que le service commence ` +
    `tout de suite et je reconnais renoncer à mon droit de rétractation de 14 jours.`
  );
}
