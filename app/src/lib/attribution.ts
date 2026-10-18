/**
 * D'où vient un inscrit (lancement public, 18/10/2026 ; migration 131).
 *
 * La landing recopie les `utm_*` et `ref` de son adresse sur le lien vers `/login`. Ici, on
 * les lit, on les nettoie (liste blanche `[a-z0-9._-]`, 64 caractères au plus — jamais une
 * adresse ni un texte libre), puis ils suivent l'inscription :
 *   - lien par e-mail : dans les métadonnées du compte créé (`signInWithOtp` › `data`),
 *     qui ne s'écrivent qu'à la création — aucun cookie, et ça marche même si le lien est
 *     ouvert dans un autre navigateur ;
 *   - Google : un cookie de première partie d'une heure (`kairo-attr`), posé seulement au
 *     clic sur « Continuer avec Google », relu puis effacé par `/auth/callback`.
 * Au retour, `record_signup_attribution` (SQL) n'écrit que pour un compte de moins de 24 h,
 * une seule fois. Module pur : testé par `__tests__/attribution.test.mts`.
 */

export const ATTRIBUTION_KEYS = ["source", "medium", "campaign", "content", "ref"] as const;
export type AttributionKey = (typeof ATTRIBUTION_KEYS)[number];
export type Attribution = Partial<Record<AttributionKey, string>>;

/** Paramètre d'URL lu pour chaque clé. */
const PARAM: Record<AttributionKey, string> = {
  source: "utm_source",
  medium: "utm_medium",
  campaign: "utm_campaign",
  content: "utm_content",
  ref: "ref",
};

/** Cookie du flux Google (une heure). */
export const ATTRIBUTION_COOKIE = "kairo-attr";
export const ATTRIBUTION_COOKIE_MAX_AGE = 60 * 60;
/** Clé des métadonnées du compte (flux par e-mail). */
export const ATTRIBUTION_META_KEY = "kairo_attr";

/** Le lien que copie « Inviter quelqu'un » (Réglages). */
export const INVITE_URL =
  "https://kairocareer.app/?utm_source=invite&utm_medium=app&utm_campaign=lancement-oct26";

const SAFE = /^[a-z0-9._-]{1,64}$/;

/** Une valeur sûre, en minuscules, ou rien. */
export function cleanValue(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const v = value.trim().toLowerCase();
  return SAFE.test(v) ? v : undefined;
}

/** Garde les seules clés connues aux valeurs sûres ; `null` s'il ne reste rien. */
export function cleanAttribution(input: unknown): Attribution | null {
  if (!input || typeof input !== "object") return null;
  const out: Attribution = {};
  for (const key of ATTRIBUTION_KEYS) {
    const v = cleanValue((input as Record<string, unknown>)[key]);
    if (v) out[key] = v;
  }
  return Object.keys(out).length ? out : null;
}

type ParamSource = URLSearchParams | Record<string, string | string[] | undefined>;

/** Lit `utm_*` et `ref` dans une adresse (ou les `searchParams` d'une page Next). */
export function attributionFromParams(params: ParamSource): Attribution | null {
  const get = (name: string): unknown => {
    if (params instanceof URLSearchParams) return params.get(name) ?? undefined;
    const v = params[name];
    return Array.isArray(v) ? v[0] : v;
  };
  const raw: Record<string, unknown> = {};
  for (const key of ATTRIBUTION_KEYS) raw[key] = get(PARAM[key]);
  return cleanAttribution(raw);
}

/**
 * `?utm_source=…` à recopier sur une redirection (visiteur anonyme renvoyé vers /login) :
 * seulement les paramètres de campagne, déjà nettoyés ; "" s'il n'y en a pas.
 */
export function campaignSearch(params: URLSearchParams): string {
  const a = attributionFromParams(params);
  if (!a) return "";
  const out = new URLSearchParams();
  for (const key of ATTRIBUTION_KEYS) if (a[key]) out.set(PARAM[key], a[key]!);
  return `?${out.toString()}`;
}

/** Champs cachés d'un formulaire de connexion : `attr_<clé>`. */
export const FIELD_PREFIX = "attr_";

/** Relit les champs cachés `attr_*` d'un envoi de formulaire. */
export function attributionFromForm(form: FormData): Attribution | null {
  const raw: Record<string, unknown> = {};
  for (const key of ATTRIBUTION_KEYS) raw[key] = form.get(FIELD_PREFIX + key) ?? undefined;
  return cleanAttribution(raw);
}

/** Valeur du cookie (JSON compact) ; relue par `fromCookie`, qui renettoie tout. */
export function toCookie(a: Attribution): string {
  return encodeURIComponent(JSON.stringify(a));
}

export function fromCookie(value: string | undefined): Attribution | null {
  if (!value) return null;
  try {
    return cleanAttribution(JSON.parse(decodeURIComponent(value)));
  } catch {
    return null;
  }
}

/** Arguments de la RPC `record_signup_attribution`. */
export function rpcArgs(a: Attribution): Record<`p_${AttributionKey}`, string | null> {
  return {
    p_source: a.source ?? null,
    p_medium: a.medium ?? null,
    p_campaign: a.campaign ?? null,
    p_content: a.content ?? null,
    p_ref: a.ref ?? null,
  };
}
