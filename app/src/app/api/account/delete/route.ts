import "server-only";
import { NextResponse } from "next/server";
import { sameOriginPost } from "@/lib/auth-link";
import { confirmationMatches } from "@/lib/account-delete";
import { deleteOwnAccount } from "@/lib/account-delete-server";
import { billingIdentity } from "@/lib/billing-session";
import { createServerSupabase } from "@/lib/supabase-server";

/** Suppression définitive par la personne : elle retape l'adresse de son compte. La procédure
 * (abonnement, carte, fichiers, données, e-mail) vit dans lib/account-delete-server.ts, partagée
 * avec la page admin. */
export async function POST(request: Request): Promise<Response> {
  if (!sameOriginPost(request.headers)) return NextResponse.json({ error: "Requête refusée : elle ne vient pas de Kairo." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { confirmation?: unknown } | null;
  const sb = await createServerSupabase();
  const me = await billingIdentity(sb);
  if (!me) return NextResponse.json({ error: "Ta session a expiré : reconnecte-toi, puis recommence." }, { status: 401 });
  if (!confirmationMatches(body?.confirmation, me.email)) {
    return NextResponse.json({ error: "Ce n'est pas l'adresse de ton compte : rien n'a été supprimé." }, { status: 400 });
  }
  const out = await deleteOwnAccount(sb);
  if (!out.ok) return NextResponse.json({ error: out.message }, { status: out.status });
  return NextResponse.json({ ok: true });
}
