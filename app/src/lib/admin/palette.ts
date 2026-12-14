/**
 * Administration › actions rapides (⌘K, admin v2, lot 4) : règles pures de la palette. Une seule forme
 * d'action : choisir → aperçu (ce qui va se passer) → confirmer → l'action serveur existante
 * (`app/admin/actions.ts`), qui journalise. Ouvrir une fiche ou un onglet n'est qu'une navigation.
 * Aucune action destructive ici (la suppression d'un compte reste dans sa fiche). Testé dans
 * `lib/__tests__/admin-palette.test.mts`.
 */
import { accountHref } from "./accounts";
import { ADMIN_HREF, ADMIN_NAV, type AdminSection } from "./nav";
import { messagesHref, writeHref } from "./support";

export interface PaletteAccount {
  id: string;
  email: string | null;
  /** Le nom donné à l'inscription (Google), s'il y en a un. */
  name?: string | null;
  isOwner: boolean;
  blocked: boolean;
}

export type ActionKey = "open" | "write" | "messages" | "gift" | "view" | "block" | "unblock" | "replay" | "shortcuts" | `go:${AdminSection}`;

export interface PaletteAction {
  key: ActionKey;
  label: string;
  /** L'action porte sur un compte : sans compte choisi, elle mène d'abord à la recherche. */
  needsAccount: boolean;
}

/** Libellé d'une action sur un compte : « Offrir un mois à … », ou nommée par l'adresse. */
const ON_ACCOUNT: Record<"open" | "write" | "messages" | "gift" | "view" | "block" | "unblock", string> = {
  open: "Ouvrir la fiche de",
  write: "Écrire à",
  messages: "Voir les messages de",
  gift: "Offrir un mois à",
  view: "Voir comme",
  block: "Suspendre",
  unblock: "Rendre l’accès à",
};

/** Sans casse ni accents (« Santé » = « sante »), apostrophes unifiées. */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").replace(/’/g, "'").toLowerCase().trim();
}

/** 0 : le texte commence par la saisie ; 1 : un mot commence par elle ; 2 : elle y est ; null : absente. */
function quality(text: string, query: string): number | null {
  const t = fold(text);
  const q = fold(query);
  if (!q) return 0;
  if (t.startsWith(q)) return 0;
  if (t.split(/[^a-z0-9]+/).some((w) => w.startsWith(q))) return 1;
  return t.includes(q) ? 2 : null;
}

function rank<T>(items: T[], query: string, text: (item: T) => string): T[] {
  return items
    .map((item, i) => ({ item, i, q: quality(text(item), query) }))
    .filter((x): x is { item: T; i: number; q: number } => x.q !== null)
    .sort((a, b) => a.q - b.q || a.i - b.i)
    .map((x) => x.item);
}

/** Les actions de la palette, filtrées par la saisie : celles du compte choisi, sinon toutes. */
export function rankActions(query: string, account: PaletteAccount | null): PaletteAction[] {
  const name = account?.email ?? "ce compte";
  const onAccount = (key: keyof typeof ON_ACCOUNT): PaletteAction => ({
    key,
    label: `${ON_ACCOUNT[key]} ${account ? name : "…"}`,
    needsAccount: true,
  });
  const actions: PaletteAction[] = account
    ? [onAccount("open"), onAccount("write"), onAccount("messages"), onAccount("gift"), onAccount("view"), onAccount(account.blocked ? "unblock" : "block")]
    : [
        onAccount("open"),
        onAccount("write"),
        onAccount("messages"),
        onAccount("gift"),
        onAccount("view"),
        onAccount("block"),
        { key: "replay", label: "Rejouer les échecs", needsAccount: false },
        ...ADMIN_NAV.map((e): PaletteAction => ({ key: `go:${e.key}`, label: `Aller à ${e.label}`, needsAccount: false })),
        { key: "shortcuts", label: "Voir les raccourcis clavier", needsAccount: false },
      ];
  return rank(actions, query, (a) => a.label);
}

/** On ne cherche un compte qu'à partir de deux caractères (jamais la liste entière). */
export const SEARCH_MIN_CHARS = 2;
export const SEARCH_LIMIT = 8;

export function searchable(query: string): boolean {
  return query.trim().length >= SEARCH_MIN_CHARS;
}

/** Les comptes trouvés (déjà filtrés par la base, adresse ou nom), dans l'ordre de la saisie ; 8 au plus. */
export function rankAccounts<T extends PaletteAccount>(query: string, accounts: T[]): T[] {
  if (!searchable(query)) return [];
  return rank(accounts, query, (a) => `${a.email ?? ""} ${a.name ?? ""}`).slice(0, SEARCH_LIMIT);
}

export type Plan =
  | { kind: "refused"; message: string }
  | { kind: "go"; href: string }
  /** La liste des raccourcis, dans la palette : rien à faire, seulement à lire. */
  | { kind: "shortcuts" }
  /** Hors de Kairo (brouillon d'e-mail, Gmail) : rien n'est envoyé ni écrit, donc rien à confirmer. */
  | { kind: "link"; href: string; newTab: boolean }
  | { kind: "confirm"; title: string; preview: string; confirm: string };

const JOURNAL = "L’action s’inscrit au journal.";

/** Ce que va faire une action, avant de la faire. */
export function planAction(key: ActionKey, account: PaletteAccount | null, ctx: { billing: boolean }): Plan {
  if (key === "shortcuts") return { kind: "shortcuts" };
  if (key.startsWith("go:")) return { kind: "go", href: ADMIN_HREF[key.slice(3) as AdminSection] };
  if (key === "replay") return { kind: "refused", message: "Les échecs se lisent au moment de rejouer." };
  if (!account) return { kind: "refused", message: "Choisis d’abord un compte." };
  if (key === "open") return { kind: "go", href: accountHref(account.id) };
  if (account.isOwner) return { kind: "refused", message: "Pas sur ton propre compte." };
  const who = account.email ?? "ce compte";
  if (key === "write" || key === "messages") {
    const href = key === "write" ? writeHref(account.email) : messagesHref(account.email);
    return href ? { kind: "link", href, newTab: key === "messages" } : { kind: "refused", message: "Ce compte n’a pas d’adresse." };
  }
  switch (key) {
    case "gift":
      if (!ctx.billing) return { kind: "refused", message: "Stripe n’est pas configuré ici." };
      return {
        kind: "confirm",
        title: `Offrir un mois à ${who}`,
        preview: `Stripe repousse sa prochaine échéance d’un mois ; sans abonnement, il lui ouvre un mois offert qui s’arrête seul. ${JOURNAL}`,
        confirm: "Offrir 1 mois",
      };
    case "view":
      return {
        kind: "confirm",
        title: `Voir comme ${who}`,
        preview: `Kairo s’ouvre tel que ce compte le voit, en lecture seule : rien ne peut y être modifié. ${JOURNAL}`,
        confirm: "Ouvrir la vue",
      };
    case "block":
      if (account.blocked) return { kind: "refused", message: "Ce compte est déjà suspendu." };
      return {
        kind: "confirm",
        title: `Suspendre ${who}`,
        preview: `Le compte n’entre plus dans Kairo et plus aucune IA ne tourne pour lui. Rien n’est effacé ; « Rendre l’accès » annule. ${JOURNAL}`,
        confirm: "Suspendre",
      };
    case "unblock":
      if (!account.blocked) return { kind: "refused", message: "Ce compte n’est pas suspendu." };
      return {
        kind: "confirm",
        title: `Rendre l’accès à ${who}`,
        preview: `Le compte retrouve Kairo dès sa prochaine page. ${JOURNAL}`,
        confirm: "Rendre l’accès",
      };
    default:
      return { kind: "refused", message: "Action inconnue." };
  }
}

export interface ReplayGroup {
  kind: string;
  label: string;
  count: number;
  ids: string[];
}

/** « Rejouer les échecs » : tous les travaux en échec sur 14 jours, comptés par cause. */
/** Au plus 300 travaux par envoi (`replayJobsAction` coupe au même nombre) : les plus récents d'abord. */
export const REPLAY_MAX = 300;

export function replayPlan(failed: { rows: ReplayGroup[]; total: number }): { kind: "refused"; message: string } | {
  kind: "confirm";
  title: string;
  preview: string;
  confirm: string;
  jobIds: string[];
} {
  const all = failed.rows.flatMap((r) => r.ids);
  if (failed.total === 0 || all.length === 0) return { kind: "refused", message: "Aucun travail en échec à rejouer." };
  const jobIds = all.slice(0, REPLAY_MAX);
  const n = jobIds.length;
  const travaux = n > 1 ? "travaux" : "travail";
  const causes = failed.rows.map((r) => `${r.label} ${r.ids.length}`).join(", ");
  // Une cause garde 200 identifiants en base, un envoi en prend 300 : le reste se rejoue au tour suivant.
  const total = Math.max(failed.total, all.length);
  const who = total > n ? `${n} des ${total} travaux (les plus récents)` : `${n} ${travaux}`;
  return {
    kind: "confirm",
    title: "Rejouer les échecs",
    preview: `${who} en échec depuis 14 jours ${n > 1 ? "repartent" : "repart"} en file : ${causes}. Chaque reprise s’inscrit au journal ; un compte sans accès n’est pas rejoué.`,
    confirm: `Rejouer ${n} ${travaux}`,
    jobIds,
  };
}
