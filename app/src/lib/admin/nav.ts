/**
 * Administration › navigation (admin v3) : le modèle unique que lisent la sidebar, la barre du téléphone
 * et la palette ⌘K. Les sept entrées dans l'ordre, leurs adresses (seule source : `ADMIN_HREF` en est
 * tirée), les deux filets, la lettre de `G` puis lettre, l'entrée active d'un chemin et la règle de
 * chaque pastille, tirée de la vue d'ensemble déjà lue (`readOverview`) : aucune requête de plus.
 * Règles pures, sans réseau ni React. Testé dans `lib/__tests__/admin-nav.test.mts`.
 */
import { plural, scanLate } from "./admin-core";
import type { Morning, MorningContext } from "./morning";

export type AdminSection = "vue" | "comptes" | "argent" | "ia" | "sante" | "support" | "journal";

export interface AdminAnchor {
  label: string;
  href: string;
}

/** L'identifiant du titre visé dans la page (« hs-tasks » pour « /admin/sante#hs-tasks »). */
export function anchorId(a: AdminAnchor): string {
  return a.href.slice(a.href.indexOf("#") + 1);
}

export interface AdminNavEntry {
  key: AdminSection;
  label: string;
  /** Le libellé de la barre du téléphone, quand le libellé entier n'y tient pas. */
  short: string;
  href: string;
  /** Nom de l'icône (`components/ui/icons.tsx`). */
  icon: "grid" | "users" | "money" | "zap" | "activity" | "message" | "clock";
  /** La lettre de `G` puis lettre, en capitale. */
  letter: string;
  /** Un filet sépare cette entrée de la précédente. */
  ruleBefore: boolean;
  /** Ancres de la page, montrées sous l'entrée quand elle est courante (Santé seule aujourd'hui). */
  anchors: readonly AdminAnchor[];
}

const SANTE = "/admin/sante";

export const ADMIN_NAV: readonly AdminNavEntry[] = [
  { key: "vue", label: "Vue d’ensemble", short: "Vue", href: "/admin", icon: "grid", letter: "V", ruleBefore: false, anchors: [] },
  { key: "comptes", label: "Comptes", short: "Comptes", href: "/admin/comptes", icon: "users", letter: "C", ruleBefore: true, anchors: [] },
  { key: "argent", label: "Argent", short: "Argent", href: "/admin/argent", icon: "money", letter: "A", ruleBefore: false, anchors: [] },
  { key: "ia", label: "IA", short: "IA", href: "/admin/ia", icon: "zap", letter: "I", ruleBefore: false, anchors: [] },
  {
    key: "sante",
    label: "Santé",
    short: "Santé",
    href: SANTE,
    icon: "activity",
    letter: "S",
    ruleBefore: true,
    anchors: [
      { label: "Tâches du jour", href: `${SANTE}#hs-tasks` },
      { label: "Interrupteurs", href: `${SANTE}#hs-switches` },
      { label: "Base", href: `${SANTE}#hs-margin` },
    ],
  },
  { key: "support", label: "Support", short: "Support", href: "/admin/support", icon: "message", letter: "P", ruleBefore: false, anchors: [] },
  { key: "journal", label: "Journal", short: "Journal", href: "/admin/journal", icon: "clock", letter: "J", ruleBefore: false, anchors: [] },
];

/** Les adresses de l'administration, par section : tirées des entrées, jamais recopiées. */
export const ADMIN_HREF = Object.fromEntries(ADMIN_NAV.map((e) => [e.key, e.href])) as Record<AdminSection, string>;

const BY_KEY = new Map(ADMIN_NAV.map((e) => [e.key, e]));
export const navEntry = (key: AdminSection): AdminNavEntry => BY_KEY.get(key)!;

/** L'entrée courante d'un chemin : la fiche d'un compte (`/admin/comptes/<id>`) reste dans Comptes. */
export function activeSection(pathname: string): AdminSection | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === ADMIN_HREF.vue) return "vue";
  const found = ADMIN_NAV.find((e) => e.key !== "vue" && (path === e.href || path.startsWith(`${e.href}/`)));
  return found?.key ?? null;
}

/** `G` puis une lettre : la section de cette lettre, sans casse. */
export function sectionForLetter(letter: string): AdminSection | null {
  const l = letter.toUpperCase();
  return ADMIN_NAV.find((e) => e.letter === l)?.key ?? null;
}

/** Au téléphone : quatre entrées dans la barre du bas, les autres dans la feuille « Plus ». */
const IN_BAR: readonly AdminSection[] = ["vue", "comptes", "sante", "support"];
export const PHONE_BAR: readonly AdminNavEntry[] = ADMIN_NAV.filter((e) => IN_BAR.includes(e.key));
export const PHONE_MORE: readonly AdminNavEntry[] = ADMIN_NAV.filter((e) => !IN_BAR.includes(e.key));

// ---------------------------------------------------------------------------------------------
// Les pastilles
// ---------------------------------------------------------------------------------------------
/**
 * Un nombre (ce qui attend, il disparaît à zéro), un point (un état, il disparaît quand tout va bien), ou
 * « non lu » : la vue d'ensemble n'a pas pu être lue, l'entrée porte un signe neutre et n'affirme rien.
 */
export type NavBadge =
  | { kind: "count"; count: number; text: string }
  | { kind: "dot"; tone: "fail" | "warn"; text: string }
  | { kind: "unread"; text: string };

/** Les entrées dont la pastille vient de la vue d'ensemble : ce sont elles qui disent « non lu ». */
const BADGED: readonly AdminSection[] = ["argent", "ia", "sante"];
export const UNREAD_TEXT = "état non lu";

/** Part du plafond de dépense d'IA à partir de laquelle l'entrée IA le dit (un point orange, s'il n'y a pas de nombre). */
export const SPEND_WARN_SHARE = 0.8;

/**
 * La pastille de chaque entrée, depuis la vue d'ensemble déjà lue (`null` : elle n'a pas pu l'être). Une
 * entrée absente n'en porte pas.
 * Vue d'ensemble, Comptes et Journal n'en portent jamais ; Support non plus tant que la base n'en donne
 * pas le compte (pas de migration). `text` dit la pastille en mots : jamais la couleur seule.
 */
export function navBadges(m: Morning | null, ctx: MorningContext): Partial<Record<AdminSection, NavBadge>> {
  const out: Partial<Record<AdminSection, NavBadge>> = {};
  // Vue d'ensemble non lue (`null`) : ni nombre ni couleur d'alerte, la barre ne sait pas.
  if (!m) {
    for (const key of BADGED) out[key] = { kind: "unread", text: UNREAD_TEXT };
    return out;
  }

  const refused = m.money?.paymentFailed ?? 0;
  if (refused > 0) out.argent = { kind: "count", count: refused, text: plural(refused, "paiement refusé", "paiements refusés") };

  // Une seule pastille par entrée : le nombre des travaux passe devant, le point n'apparaît que sans
  // nombre ; dans les deux cas le nom lu dit la dépense dès 80 % du plafond.
  const jobs = m.jobsFailed + m.jobsStuck;
  const spend =
    m.ai.spentUsd >= ctx.capUsd
      ? "plafond de dépense d’IA atteint"
      : m.ai.spentUsd >= ctx.capUsd * SPEND_WARN_SHARE
        ? `dépense d’IA à ${Math.round(SPEND_WARN_SHARE * 100)} % du plafond`
        : null;
  if (jobs > 0) {
    const text = plural(jobs, "travail en échec ou bloqué", "travaux en échec ou bloqués");
    out.ia = { kind: "count", count: jobs, text: spend ? `${text}, ${spend}` : text };
  } else if (spend) out.ia = { kind: "dot", tone: "warn", text: spend };

  if (m.health.sentinel?.ok === false) out.sante = { kind: "dot", tone: "fail", text: "la sentinelle a vu une panne" };
  else {
    const watch = [m.health.soberMode ? "mode sobre allumé" : null, scanLate(m.health.lastScanAt, ctx.now) ? "dernier scan en retard" : null].filter(Boolean);
    if (watch.length) out.sante = { kind: "dot", tone: "warn", text: watch.join(", ") };
  }
  return out;
}

/** Le chiffre affiché dans une pastille : « 99+ » au-delà de 99 (la pastille garde sa largeur). Le nom lu garde le nombre exact. */
export function badgeFigure(count: number): string {
  return count > 99 ? "99+" : String(count);
}

/** Le nom accessible d'une entrée : son libellé, puis ce que dit sa pastille. */
export function entryName(entry: AdminNavEntry, badge: NavBadge | undefined): string {
  return badge ? `${entry.label}, ${badge.text}` : entry.label;
}

/** Le point de « Plus » : il résume les pastilles des entrées que la feuille cache ; un nombre y compte pour du rouge. */
export function moreBadge(badges: Partial<Record<AdminSection, NavBadge>>): NavBadge | undefined {
  const hidden = PHONE_MORE.flatMap((e) => (badges[e.key] ? [{ entry: e, badge: badges[e.key]! }] : []));
  if (hidden.length === 0) return undefined;
  const text = hidden.map(({ entry, badge }) => `${entry.label} : ${badge.text}`).join(" ; ");
  // Rien de lu derrière « Plus » : le même signe neutre, ni rouge ni orange.
  if (hidden.every(({ badge }) => badge.kind === "unread")) return { kind: "unread", text };
  const fail = hidden.some(({ badge }) => badge.kind === "count" || (badge.kind === "dot" && badge.tone === "fail"));
  return { kind: "dot", tone: fail ? "fail" : "warn", text };
}

/** Le temps laissé entre G et la lettre : au-delà, G est oublié. */
export const GO_CHORD_MS = 1500;

/**
 * « G puis une lettre » : G arme, la lettre d'une section y mène, toute autre touche (ou le temps) désarme.
 * `taken` : l'accord était armé quand la touche est arrivée, elle appartient donc à la barre et à personne
 * d'autre (sur Comptes, le registre écoute aussi J et K : `G J` ouvre le Journal sans descendre d'une ligne).
 * Une lettre seule, ou venue trop tard, n'est pas prise : elle reste à la page.
 * Pur : le composant garde `armedAt` et appelle à chaque touche sans modificateur, hors saisie.
 */
export function goChord(
  armedAt: number | null,
  key: string,
  now: number,
): { armedAt: number | null; go: AdminSection | null; taken: boolean } {
  const k = key.toLowerCase();
  const taken = armedAt !== null && now - armedAt <= GO_CHORD_MS;
  if (k === "g") return { armedAt: now, go: null, taken };
  if (!taken) return { armedAt: null, go: null, taken: false };
  return { armedAt: null, go: sectionForLetter(k), taken: true };
}

export interface Shortcut {
  keys: string[];
  label: string;
}

/** Les raccourcis de l'administration, dans l'ordre où on les apprend ; « ? » les affiche dans la palette. */
export function shortcutList(mac: boolean): Shortcut[] {
  const mod = mac ? "⌘" : "Ctrl";
  return [
    { keys: [mod, "K"], label: "Chercher ou agir" },
    { keys: [mod, "\\"], label: "Replier ou déplier la barre" },
    ...ADMIN_NAV.map((e) => ({ keys: ["G", e.letter.toUpperCase()], label: `Aller à ${e.label}` })),
    { keys: ["?"], label: "Voir ces raccourcis" },
  ];
}

/** Les pastilles se relisent au retour sur l'onglet, au plus une fois par minute ; jamais sur un minuteur. */
export const REFRESH_MIN_MS = 60_000;
export function refreshDue(lastReadAt: number, now: number): boolean {
  return now - lastReadAt >= REFRESH_MIN_MS;
}

/** Le repli de la barre de l'admin : son propre choix, gardé à part de celui de l'app (`kairo.sidebar`). */
export const ADMIN_SIDE_KEY = "kairo.admin.sidebar";
/** Script inline du layout : pose `data-admin-side="collapsed"` sur <html> avant le premier rendu. Jamais d'erreur. */
export const ADMIN_SIDE_BOOT = `try{if(localStorage.getItem(${JSON.stringify(ADMIN_SIDE_KEY)})==="collapsed")document.documentElement.dataset.adminSide="collapsed"}catch(e){}`;
