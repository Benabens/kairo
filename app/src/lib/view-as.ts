/**
 * Vue lecture seule côté serveur (RSC, actions, routes) : le cookie de la requête. Les règles sont
 * dans `view-as-core.ts` ; la garantie, en base (migration 240, docs/adr/0006).
 */
import "server-only";
import { cookies, headers } from "next/headers";
import { parseViewAs, secureRequest, viewAsCookieName, type ViewAs } from "./view-as-core";

export async function requestIsSecure(): Promise<boolean> {
  const h = await headers();
  return secureRequest(h.get("x-forwarded-proto"), h.get("host"));
}

/** La vue demandée par le cookie de cette requête, ou `null`. Le cookie seul ne prouve rien : seule
 *  la base décide (jeton du propriétaire), voir `createServerSupabase`. */
export async function requestedViewAs(): Promise<ViewAs | null> {
  const store = await cookies();
  return parseViewAs(store.get(viewAsCookieName(await requestIsSecure()))?.value);
}
