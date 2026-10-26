/**
 * Logique d'affichage du panneau (pure) : groupes, compteur, textes. Les libellés sont ceux
 * de la spec (§ 9.1, § 9.5) : factuels, tutoiement, jamais d'alerte ni de reproche, aucun mot
 * de l'implémentation (« pilote », « widget »).
 */
import type { BlockedReason, BrainNotice, FieldChoice, FieldValue, PanelField, RunView, WriteReason } from "@kairo/lib/copilot";
import { declines, parsePairingCode } from "@kairo/lib/copilot";
import { loginFirst, notFilled, PLATFORM_LABELS, type Platform } from "@kairo/lib/ats";
import type { ProfileKind } from "../shared/documents";

/** Le code d'appairage tel qu'on le montre pendant la saisie : majuscules, tiret au milieu, huit caractères. */
export function formatPairingCode(typed: string): string {
  const raw = typed.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 8);
  return raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
}

/** Un code complet et lisible : de quoi déranger Kairo. */
export function pairingCodeReady(typed: string): boolean {
  return parsePairingCode(typed) !== null;
}

export interface Groups {
  you: PanelField[];
  check: PanelField[];
  sure: PanelField[];
  /** Ses propres réponses à ce formulaire : montrées, pour qu'elle puisse les garder — et voir celles qui le sont. */
  answered: PanelField[];
  /** Facultatifs laissés vides : rien à régler, repliés. */
  optional: PanelField[];
  /** Questions du dossier que cette page ne pose pas. */
  absent: PanelField[];
}

export function grouped(fields: PanelField[]): Groups {
  const here = fields.filter((f) => f.surveyKey !== null);
  return {
    you: here.filter((f) => f.state === "you" && !f.optional),
    optional: here.filter((f) => f.state === "you" && f.optional),
    check: here.filter((f) => f.state === "check"),
    sure: here.filter((f) => f.state === "sure" && !f.retain),
    answered: here.filter((f) => f.state === "sure" && f.retain),
    absent: fields.filter((f) => f.surveyKey === null),
  };
}

/** Les champs de la page, dans l'ordre du relevé (bascule « ordre de la page », spec § 9.1). */
export function inPageOrder(fields: PanelField[]): PanelField[] {
  const rank = (f: PanelField): number => f.rank ?? Number.MAX_SAFE_INTEGER;
  return fields.filter((f) => f.surveyKey !== null).sort((a, b) => rank(a) - rank(b));
}

const plural = (n: number, one: string, many: string): string => (n > 1 ? many : one);

export function summaryLine(g: Groups): string {
  const sure = g.sure.length + g.answered.length;
  return `${g.you.length} à toi · ${g.check.length} à vérifier · ${sure} ${plural(sure, "sûr", "sûrs")}`;
}

/* « Retenir pour mes prochaines candidatures » (décision du 13/10) : Kairo ne devine plus un fait
   sur elle, il le demande — une fois, si elle le lui fait retenir. `company` : la réponse est
   propre à cet employeur. */

/** Le geste, sur une réponse qu'elle vient de donner. */
export function retainOffer(company?: string): string {
  return company ? `Retenir pour mes prochaines candidatures chez ${company}` : "Retenir pour mes prochaines candidatures";
}

/** Une fois retenue. */
export function retainKept(company?: string): string {
  return company ? `Retenue pour tes prochaines candidatures chez ${company}.` : "Retenue pour tes prochaines candidatures.";
}

/**
 * Typographie française d'un texte montré : pas de retour à la ligne entre un guillemet et son
 * mot, ni avant « : ; ? ! » (espaces insécables — U+00A0, que toute police porte).
 */
export function typo(text: string): string {
  return text.replace(/« /g, "«\u00a0").replace(/ ([»:;?!])/g, "\u00a0$1");
}

/** La durée d'un exercice à faire (`task`), telle que la page l'annonce ; null : elle n'en dit rien. */
export function taskTime(task: { minutes: number | null }): string | null {
  const m = task.minutes;
  if (m === null) return null;
  if (m < 60) return `≈ ${m} min`;
  const rest = m % 60;
  return `≈ ${Math.floor(m / 60)} h${rest ? ` ${String(rest).padStart(2, "0")}` : ""}`;
}

export function optionalLine(n: number): string {
  return `${n} ${plural(n, "facultatif laissé vide", "facultatifs laissés vides")}`;
}

/**
 * Ce qu'un clic sur une solution écrit : la réponse du champ, puis les champs qui vont avec
 * (l'échelle avec la tranche) — chacun dans la forme de sa question (un choix multiple reçoit
 * une liste). Un champ lié que la vue ne porte pas n'est pas écrit.
 */
export function choiceWrites(fields: PanelField[], field: PanelField, choice: FieldChoice): [string, FieldValue][] {
  const shaped = (f: PanelField, value: string): FieldValue => (f.type === "multi_value_multi_select" ? [value] : value);
  const linked = Object.entries(choice.also ?? {}).flatMap(([key, value]): [string, FieldValue][] => {
    const other = fields.find((f) => f.key === key && f.editable);
    return other ? [[key, shaped(other, value)]] : [];
  });
  return [[field.key, shaped(field, choice.value)], ...linked];
}

/**
 * Un choix multiple après qu'elle a coché ou décoché `option` : les options choisies, dans
 * l'ordre de la liste. « Ne pas répondre » ne va avec aucune autre réponse : cocher l'une retire
 * l'autre (constat du 13/10 : les deux partaient ensemble).
 */
export function toggled(options: readonly string[], chosen: readonly string[], option: string, on: boolean): string[] {
  const kept = on ? chosen.filter((c) => declines(c) === declines(option)) : chosen;
  return options.filter((o) => (o === option ? on : kept.includes(o)));
}

/** « À vérifier » écrits dans la page et pas encore relus : ce que le compteur compte (spec § 9.5). */
export function unreviewed(fields: PanelField[]): PanelField[] {
  return fields.filter((f) => f.surveyKey !== null && f.state === "check" && f.write === "ok" && f.reviewedAt === null);
}

export function counterLine(n: number): string {
  if (n === 0) return "Tout est relu";
  return `${n} ${plural(n, "champ", "champs")} à vérifier, pas encore ${plural(n, "relu", "relus")}`;
}

export function sentReport(fields: PanelField[]): string {
  const left = unreviewed(fields);
  if (left.length === 0) return "Envoyée — carte passée en Candidaté.";
  const names = left.map((f) => f.label).join(", ");
  return left.length === 1
    ? `Envoyée. 1 champ à vérifier est parti sans relecture : ${names} — rien n'a été retenu pour lui.`
    : `Envoyée. ${left.length} champs à vérifier sont partis sans relecture : ${names} — rien n'a été retenu pour eux.`;
}

/** Pourquoi une réponse n'est pas (ou pas telle quelle) dans la page. */
const WRITE_NOTES: Record<string, string> = {
  no_mark: "Proposé ici, pas écrit dans la page.",
  occupied: "La page contient déjà une autre valeur : vérifie-la.",
  no_option: "Cette réponse n'est pas dans la liste du formulaire : choisis dans la page.",
  ambiguous: "Plusieurs choix possibles dans la page : choisis toi-même.",
  not_found: "Cette question n'est plus dans la page.",
  hidden: "Cette question n'est pas affichée dans la page.",
  no_driver: "Kairo ne sait pas remplir ce champ : à toi, dans la page.",
  forbidden: "Kairo n'écrit jamais dans ce champ : à toi, dans la page.",
  verify_failed: "Écriture ratée — à toi, dans la page.",
  error: "Écriture ratée — à toi, dans la page.",
};

const DOCUMENT_LABELS: Record<ProfileKind, string> = { cv: "CV", transcript: "Relevé de notes" };

/**
 * Ce qui sera joint pour un document, dit en une ligne. `source` : d'où il vient — le panneau
 * en tire ses gestes (remplacer, retirer, ouvrir Réglages).
 */
export function documentLine(kind: ProfileKind, entry: { device: string | null; profile: boolean }, reachable: boolean): { text: string; source: "device" | "profile" | "none" | "unknown" } {
  const label = DOCUMENT_LABELS[kind];
  if (entry.device) return { text: `${label} : ${entry.device} · choisi sur cet appareil`, source: "device" };
  if (entry.profile) return { text: `${label} : celui de ton profil Kairo`, source: "profile" };
  if (!reachable) return { text: `${label} : Kairo est injoignable, impossible de lire ton profil pour l'instant.`, source: "unknown" };
  return { text: `${label} : aucun. Dépose-le dans Kairo › Réglages › Copilote, puis recharge la page du formulaire.`, source: "none" };
}

/**
 * Un champ « à toi » faute de réponse dans son profil (brief du 26/10) : les réponses qu'un clic
 * écrit (dire « rien » à la façon du formulaire, une option) et où compléter son profil pour la
 * prochaine fois. Rien quand l'envoi est en cours ; pas de réponse d'un clic sur un champ qu'elle
 * ne peut pas modifier ici.
 */
export function youOffers(f: PanelField, frozen: boolean): { choices: FieldChoice[]; add: NonNullable<PanelField["add"]> | null } {
  if (frozen || f.state !== "you") return { choices: [], add: null };
  return { choices: f.editable ? (f.choices ?? []) : [], add: f.add ?? null };
}

export function fieldNote(f: PanelField): string | null {
  if (f.writeReason === "no_file") return "Ce document n'est ni dans ton profil Kairo ni sur cet appareil : dépose-le dans Kairo › Réglages › Copilote, ou joins-le dans la page.";
  if (f.write === "skipped" || f.write === "failed") return WRITE_NOTES[f.writeReason as WriteReason] ?? WRITE_NOTES.error;
  return f.note;
}

const BLOCKED: Record<BlockedReason, string> = {
  // Jamais de compte créé ni de mot de passe saisi par le copilote (spec § 1) : il le dit, et dit quoi faire si rien ne repart.
  login_required: "Ce site demande une connexion avant le formulaire. Connecte-toi (ou crée ton compte) toi-même : je ne le fais jamais à ta place. Je reprends dès que le formulaire s'affiche ; si rien ne repart, reclique l'icône Kairo.",
  // Annonce retirée par l'employeur (passe de nuit de Kairo, migration 125 ; test réel du 17/10).
  posting_closed: "Offre retirée : l'annonce n'est plus en ligne.",
  no_form: "Formulaire introuvable sur cette page.",
  needs_permission: "Kairo n'a pas accès à ce site.",
  unsupported: "Ce site n'est pas encore géré par le copilote. Remplis le formulaire dans la page ; une fois envoyée, passe la candidature en « postulé » dans Kairo.",
  error: "Le remplissage s'est arrêté. Recharge la page pour le reprendre.",
};

/**
 * Une plateforme que le copilote ne remplit pas (`NOT_FILLED`, lib/ats.ts — point 31) : dite par
 * son nom, et la connexion à faire quand le site en demande une (`loginFirst`). L'envoi ne sera pas
 * vu par le copilote : c'est elle qui passe la candidature en « postulé ».
 */
export function unhandledLine(platform: Platform): string {
  const login = loginFirst(platform)
    ? "Ce site demande un compte par entreprise : connecte-toi toi-même dans cet onglet (je ne le fais jamais), puis remplis"
    : "Remplis";
  return `${PLATFORM_LABELS[platform]} n'est pas encore pris en charge par le copilote. ${login} le formulaire dans la page. Une fois envoyée, passe la candidature en « postulé » dans Kairo.`;
}
/** Au-delà, un formulaire qui ne s'est pas présenté au copilote ne garde pas « Ouverture… » (point 31). */
export const OPENING_PATIENCE_MS = 60_000;
const NOT_SHOWN_UP = "Le formulaire ne s'est pas présenté au copilote. S'il demande une connexion, connecte-toi toi-même ; sinon recharge la page ou clique l'icône Kairo sur son onglet.";

/**
 * L'état du remplissage, en une phrase ; null : la liste des champs parle d'elle-même.
 * `waitedMs` : depuis quand le panneau voit ce remplissage « en ouverture » (pas depuis sa
 * création : un remplissage d'un lot s'ouvre parfois bien après).
 */
export function statusLine(view: RunView, waitedMs = 0): string | null {
  const { state, blockedReason } = view.run;
  if (state === "blocked") {
    const provider = view.run.provider;
    if (blockedReason === "unsupported" && provider && notFilled(provider)) return unhandledLine(provider);
    return BLOCKED[blockedReason ?? "error"];
  }
  if (state === "queued" || state === "opening") return waitedMs > OPENING_PATIENCE_MS ? NOT_SHOWN_UP : "Ouverture du formulaire…";
  if (state === "reading") return "Lecture du formulaire…";
  if (state === "resolving" || view.brain !== "idle") {
    // Le compte du propriétaire est servi par son Mac ; tous les autres par le service de Kairo.
    if (view.brain !== "waiting") return view.brainOnMac ? "Ton remplissage attend ton Mac…" : "Kairo prépare tes réponses…";
    // Vingt secondes sans lui : Kairo remplit alors par les règles seules — s'il a le profil candidat.
    return view.brainOnMac
      ? "Ton Mac ne répond pas : ton remplissage l'attend. Sans lui, Kairo remplit par les règles seules ce que ton profil candidat (Réglages) sait."
      : "Kairo met plus de temps que prévu. Tes réponses arriveront ici dès qu'elles seront prêtes.";
  }
  if (state === "filling") return "Écriture dans la page…";
  if (state === "interrupted") return "Remplissage interrompu. Recharge la page du formulaire pour le reprendre.";
  if (state === "abandoned") return "Remplissage fermé.";
  return null;
}

/** Une phrase pour la personne, et au besoin où aller dans Kairo (chemin de l'app). */
export interface Notice {
  text: string;
  link?: { label: string; path: string };
}

const RULES_ONLY = "Kairo a rempli ce que ton profil sait ; le reste est à toi.";
const NOTICES: Record<BrainNotice, Notice> = {
  no_profile: {
    text: "Ton profil candidat est vide : Kairo n'a rien à écrire. Remplis-le, puis recharge cette page.",
    link: { label: "Remplir mon profil candidat", path: "/reglages#ap-title" },
  },
  quota: {
    text: `Tu as utilisé les candidatures aidées par l'IA de ton abonnement ce mois-ci. ${RULES_ONLY}`,
    link: { label: "Voir mon abonnement", path: "/reglages#sub-title" },
  },
  spend_cap: { text: `L'aide de l'IA est en pause pour ton compte jusqu'au mois prochain. ${RULES_ONLY}` },
  global_cap: { text: `L'aide de l'IA est indisponible pour l'instant. ${RULES_ONLY}` },
  unavailable: { text: `L'aide de l'IA est indisponible pour l'instant. ${RULES_ONLY}` },
  subscription: {
    text: `L'aide de l'IA est réservée aux abonnés. ${RULES_ONLY}`,
    link: { label: "S'abonner", path: "/abonnement" },
  },
  // Compte servi par le Mac de son propriétaire : rien de payant ne le remplace, les règles si.
  mac_unreachable: { text: "Ton Mac n'a pas répondu : Kairo a rempli par les règles seules, sans IA. Quand il est allumé, recharge cette page : l'IA complètera le reste." },
  unsupported: { text: "Kairo ne sait pas encore préparer ce formulaire. Remplis-le dans la page : ta candidature reste suivie." },
  form_mismatch: { text: "Cet onglet n'affiche pas le formulaire de cette candidature. Rouvre-la depuis Kairo." },
  failed: { text: "La préparation de tes réponses n'a pas abouti. Recharge la page pour réessayer." },
};

/** Ce que la dernière préparation a à dire ; null : rien. Jamais d'impasse : chaque phrase dit quoi faire. */
export function noticeOf(view: RunView): Notice | null {
  return view.notice ? (NOTICES[view.notice] ?? null) : null;
}

/* Mode générique : la carte « Remplir cette page ? » — ce qui va se passer, sur quel site, pour quelle candidature. */

/** Le site, tel qu'on le lit dans la barre d'adresse (sans « https:// »). */
export function siteName(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}

/* --- File « À envoyer » : une candidature à la fois ------------------------------------- */

/** Où on en est : « File · 2 sur 5 ». */
export function queueLine(queue: { position: number; total: number }): string {
  return `File · ${queue.position} sur ${queue.total}`;
}

/** Celle qui vient ensuite, comme l'en-tête du panneau la nommera : société, puis poste. */
export function queueNextLine(next: { title: string | null; company: string | null }): string {
  const name = [next.company, next.title].filter(Boolean).join(" · ");
  return name ? `Ensuite : ${name}` : "Ensuite : une autre candidature";
}

/** Le geste vers la suivante : après l'envoi, c'est la suite ; avant, c'est passer celle-ci. */
export function queueAction(sent: boolean): { label: string; hint: string | null; primary: boolean } {
  return sent
    ? { label: "Ouvrir la suivante", hint: null, primary: true }
    : { label: "Passer celle-ci", hint: "Elle reste à faire dans ta Wishlist.", primary: false };
}

export const QUEUE_LAST = "C'est la dernière de la file.";

export function confirmSiteLine(origin: string, job: string | null): string {
  const where = `Kairo ne connaît pas ce site : ${siteName(origin)}.`;
  return job ? `${where} Ta candidature : ${job}.` : where;
}

export const SITE_SCOPE = "Il n'y remplira que ton identité, tes coordonnées, tes études, ton CV et tes liens. Le reste est à toi.";
export const SITE_CHECK = "Vérifie que c'est bien le formulaire de l'employeur avant de continuer.";
/** Sur LinkedIn ou Indeed : Kairo n'y fait rien, et dit où aller. */
export const AGGREGATOR_NOTE = "Kairo ne lit ni ne remplit rien sur LinkedIn et Indeed. Clique leur bouton « Postuler » pour arriver sur le site de l'employeur, puis clique l'icône Kairo.";
