/**
 * « Ne plus recevoir » le résumé du jour, sans connexion (docs/EMAIL.md § Désinscription).
 * - POST en un clic (RFC 8058, Gmail et Apple Mail : corps `List-Unsubscribe=One-Click`, jeton dans
 *   l'adresse de l'en-tête `List-Unsubscribe`) → 200, rien à afficher.
 * - POST du bouton de `/desinscription` (champ `t`) → 303 vers la page, qui dit l'issue.
 * - GET (adresse de l'en-tête ouverte dans un navigateur, ou par un antivirus) : AUCUN effet,
 *   renvoi vers la page à bouton.
 * La signature du lien (KAIRO_UNSUB_SECRET) dit le compte ; la fonction 225 éteint son
 * `alert_email` avec le jeton serveur (BILLING_RPC_SECRET) : jamais la service-role sur Vercel.
 */
import { NextResponse } from "next/server";
import { unsubscribeSecret, verifyUnsubscribeToken } from "@/lib/unsubscribe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type UnsubscribeOutcome = "fait" | "expire" | "invalide" | "indisponible";

async function turnOff(token: string): Promise<UnsubscribeOutcome> {
  const check = verifyUnsubscribeToken(unsubscribeSecret(), token);
  if (!check.ok) return check.reason === "expiré" ? "expire" : "invalide";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const secret = process.env.BILLING_RPC_SECRET;
  if (!url || !key || !secret) return "indisponible";
  try {
    const res = await fetch(`${url}/rest/v1/rpc/kairo_alert_unsubscribe`, {
      method: "POST",
      headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ p_secret: secret, p_user: check.userId }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? "fait" : "indisponible";
  } catch {
    return "indisponible";
  }
}

export async function POST(request: Request): Promise<Response> {
  const here = new URL(request.url);
  const form = await request.formData().catch(() => null);
  const field = form?.get("t");
  const token = typeof field === "string" && field ? field : (here.searchParams.get("t") ?? "");
  const outcome = await turnOff(token);
  if (form?.get("List-Unsubscribe") === "One-Click") {
    const status = outcome === "fait" ? 200 : outcome === "indisponible" ? 503 : 400;
    return new NextResponse(outcome === "fait" ? "Désinscription faite." : "Désinscription refusée.", { status });
  }
  return NextResponse.redirect(new URL(`/desinscription?etat=${outcome}`, here), 303);
}

export function GET(request: Request): Response {
  const here = new URL(request.url);
  const token = here.searchParams.get("t") ?? "";
  return NextResponse.redirect(new URL(`/desinscription?t=${encodeURIComponent(token)}`, here), 303);
}
