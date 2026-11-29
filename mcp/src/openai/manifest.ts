/**
 * Règles du manifeste `openai/package/plugin.json` pour le dépôt dans l'annuaire ChatGPT (portail
 * platform.openai.com/plugins ; limites lues le 24/11 sur developers.openai.com/plugins). On tient les
 * limites du DÉPÔT final, plus strictes que celles de la validation du paquet (nom 30 et non 80…).
 */

/** Monétisation : interdite dans l'app (descriptions, sorties, vues). */
export const MONEY =
  /abonn|subscri|€|\$\s?\d|\btarif|\bpayant|\bgratuit|upgrade|premium|kairo pro\b|stripe|pricing|\bprice\b|checkout|code promo|discount|\bréduction/i;

export const CATEGORIES = [
  "Productivity",
  "Creativity",
  "Developer Tools",
  "Business & Operations",
  "Data & Analytics",
  "Communication",
  "Education & Research",
  "Security",
  "Finance",
  "Healthcare",
  "Travel",
  "Entertainment",
  "Other",
] as const;

interface Iface {
  displayName?: string;
  shortDescription?: string;
  longDescription?: string;
  developerName?: string;
  category?: string;
  capabilities?: string[];
  websiteURL?: string;
  privacyPolicyURL?: string;
  termsOfServiceURL?: string;
  supportURL?: string;
  defaultPrompt?: string[];
  brandColor?: string;
  composerIcon?: string;
  logo?: string;
}

export interface PluginManifest {
  name?: string;
  version?: string;
  description?: string;
  keywords?: string[];
  extensions?: { "com.openai"?: { interface?: Iface } };
}

const singleLine = (s: string) => !/[\r\n]/.test(s);
const https = (s: string | undefined) => typeof s === "string" && /^https:\/\/[^\s]+$/.test(s) && s.length <= 1024;

/** Liste des écarts (vide = conforme). */
export function manifestProblems(m: PluginManifest): string[] {
  const out: string[] = [];
  const need = (ok: boolean, why: string) => {
    if (!ok) out.push(why);
  };
  need(typeof m.name === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(m.name) && m.name.length <= 64, "name : kebab-case ASCII ≤ 64");
  need(typeof m.version === "string" && /^\d+\.\d+\.\d+$/.test(m.version), "version : semver");
  need(typeof m.description === "string" && m.description.length <= 1024, "description ≤ 1024");
  need((m.keywords ?? []).length <= 25, "keywords ≤ 25");
  const i = m.extensions?.["com.openai"]?.interface ?? {};
  const d = i.displayName ?? "";
  need(d.length > 0 && d.length <= 30 && singleLine(d), "displayName : 1 à 30 caractères, une ligne");
  need(!/\b(mcp|plugin|server|chatgpt|openai)\b/i.test(d), "displayName : ni « MCP », ni « Plugin », ni « Server », ni OpenAI/ChatGPT");
  need(d.includes(" "), "displayName : pas un nom générique d'un seul mot");
  const s = i.shortDescription ?? "";
  need(s.length > 0 && s.length <= 30 && singleLine(s), "shortDescription : 1 à 30 caractères, une ligne");
  need((i.longDescription ?? "").length > 0 && (i.longDescription ?? "").length <= 4000, "longDescription : 1 à 4000");
  need((i.developerName ?? "").length > 0 && (i.developerName ?? "").length <= 80, "developerName ≤ 80");
  need((CATEGORIES as readonly string[]).includes(i.category ?? ""), "category : une de la liste du portail");
  need((i.capabilities ?? []).length <= 20 && (i.capabilities ?? []).every((c) => c.length <= 120), "capabilities ≤ 20 × 120");
  for (const k of ["websiteURL", "supportURL", "privacyPolicyURL", "termsOfServiceURL"] as const) need(https(i[k]), `${k} : https`);
  const prompts = i.defaultPrompt ?? [];
  need(prompts.length >= 1 && prompts.length <= 3, "defaultPrompt : 1 à 3");
  need(
    prompts.every((p) => p.length <= 128 && !p.includes("@")),
    "defaultPrompt : ≤ 128, sans @mention",
  );
  need(new Set(prompts.map((p) => p.normalize("NFKC").toLowerCase())).size === prompts.length, "defaultPrompt : uniques");
  need(/^#[0-9A-Fa-f]{6}$/.test(i.brandColor ?? ""), "brandColor : #RRGGBB");
  for (const k of ["logo", "composerIcon"] as const) need(/^\.\/assets\/[a-z0-9-]+\.png$/.test(i[k] ?? ""), `${k} : ./assets/<nom>.png`);
  for (const [k, v] of Object.entries({ ...i, description: m.description })) {
    if (typeof v === "string" && MONEY.test(v)) out.push(`${k} : mentionne un prix ou un abonnement`);
  }
  for (const p of prompts) if (MONEY.test(p)) out.push(`defaultPrompt : mentionne un prix ou un abonnement`);
  return out;
}
