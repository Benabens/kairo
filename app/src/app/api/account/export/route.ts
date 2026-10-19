/**
 * POST /api/account/export → les données du compte, en un fichier JSON (RGPD : droits d'accès et
 * de portabilité). Ouvert à tout compte connecté, abonné ou non (lib/paywall.ts : `/api/account`
 * reste ouvert) : c'est la base qui lit, pour ce seul compte (`kairo_account_export`, migration
 * 141), trois fois par jour au plus. Rien du contenu n'est journalisé. POST, pas GET : une page d'un
 * autre site ne peut pas, par un simple lien, consommer les exports du jour d'un compte connecté.
 */
import { NextResponse } from "next/server";
import { CONTACT_EMAIL } from "@/lib/legal";
import { errorSummary, logEvent } from "@/lib/log";
import { createServerSupabase } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

const pgCode = (err: unknown): string => String((err as { code?: unknown } | null)?.code ?? "");

export async function POST(): Promise<Response> {
  const sb = await createServerSupabase();
  const { data: auth, error: authError } = await sb.auth.getClaims();
  const userId = (auth?.claims as { sub?: unknown } | undefined)?.sub;
  if (authError || typeof userId !== "string") return NextResponse.json({ error: "Connecte-toi pour exporter tes données." }, { status: 401 });

  const { data, error } = await sb.rpc("kairo_account_export");
  if (error) {
    const code = pgCode(error);
    if (code === "54000") return NextResponse.json({ error: "Trois exports par jour au plus\u00a0: réessaie demain." }, { status: 429 });
    if (code === "PGRST202" || code === "42883") {
      return NextResponse.json({ error: `L'export n'est pas encore disponible\u00a0: écris à ${CONTACT_EMAIL} pour recevoir tes données.` }, { status: 503 });
    }
    logEvent("error", "account_export_failed", { userId, error: errorSummary(error) });
    return NextResponse.json({ error: "L'export n'a pas abouti. Réessaie dans un moment." }, { status: 500 });
  }
  logEvent("info", "account_export", { userId });
  const day = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="kairo-export-${day}.json"`,
      "cache-control": "no-store",
    },
  });
}
