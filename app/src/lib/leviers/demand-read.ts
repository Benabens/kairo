import "server-only";
/**
 * Compétences demandées des fiches cibles, lues au serveur avec la page (une requête par fiche
 * cible, en parallèle ; une fiche sans rôle n'en a pas). Fiche absente du résultat = bloc masqué.
 */
import { serverSupabase } from "../server-supabase";
import type { SkillDemand } from "./demand";
import { readDemand } from "./demand-db";
import type { SkillPost } from "./veille";
import { demoDemand } from "./veille-demo";

/** Au plus autant de fiches cibles lues d'un coup (au-delà, la page reste lisible sans le bloc). */
const MAX_TARGETS = 12;

export async function readDemands(posts: readonly SkillPost[]): Promise<Record<string, SkillDemand>> {
  const targets = posts.filter((p): p is SkillPost & { role: string } => !!p.role).slice(0, MAX_TARGETS);
  if (!targets.length) return {};
  const sb = await serverSupabase();
  if (!sb) {
    const demo = demoDemand();
    return Object.fromEntries(targets.filter((p) => p.role === demo.role).map((p) => [p.id, demo]));
  }
  const read = (p: (typeof targets)[number]) => readDemand(sb, p.role, p.id).catch(() => null);
  // La première seule d'abord : sans la 242 (ou sans accès), les autres échoueraient de même.
  const first = await read(targets[0]);
  if (!first) return {};
  const rest = await Promise.all(targets.slice(1).map(read));
  return Object.fromEntries([first, ...rest].flatMap((d, i) => (d ? [[targets[i].id, d]] : [])));
}
