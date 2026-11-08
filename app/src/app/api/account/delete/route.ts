import "server-only";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { billingIdentity, subscriptionOf } from "@/lib/billing-session";
import { billingEnabled, stripe } from "@/lib/billing-server";
import { createServerSupabase } from "@/lib/supabase-server";

/** Suppression définitive : secret et opérations privilégiées restent exclusivement au serveur. */
export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { confirmation?: unknown } | null;
  if (body?.confirmation !== "SUPPRIMER") return NextResponse.json({ error: "Confirmation incorrecte." }, { status: 400 });

  const sb = await createServerSupabase();
  const me = await billingIdentity(sb);
  if (!me) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: "Suppression indisponible. Écris à ben@kairocareer.app." }, { status: 503 });

  const sub = await subscriptionOf(sb, me.userId, { strict: true });
  if (sub.stripeSubscriptionId && !billingEnabled()) {
    return NextResponse.json({ error: "La résiliation est indisponible. Écris à ben@kairocareer.app." }, { status: 503 });
  }
  if (sub.stripeSubscriptionId) await stripe().subscriptions.cancel(sub.stripeSubscriptionId);

  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  for (const bucketName of ["apply-documents", "cv-adapted", "interview-files"]) {
    const bucket = admin.storage.from(bucketName);
    const { data: files, error: listError } = await bucket.list(me.userId, { limit: 1000 });
    if (listError) return NextResponse.json({ error: "Les fichiers n'ont pas pu être effacés. Écris à ben@kairocareer.app." }, { status: 500 });
    if (files?.length) {
      const { error: removeError } = await bucket.remove(files.map((file) => `${me.userId}/${file.name}`));
      if (removeError) return NextResponse.json({ error: "Les fichiers n'ont pas pu être effacés. Écris à ben@kairocareer.app." }, { status: 500 });
    }
  }
  const { error: dataError } = await admin.rpc("kairo_delete_account_data", { p_user: me.userId });
  if (dataError) return NextResponse.json({ error: "Les données n'ont pas pu être effacées. Écris à ben@kairocareer.app." }, { status: 500 });
  const { error } = await admin.auth.admin.deleteUser(me.userId);
  if (error) return NextResponse.json({ error: "Le compte n'a pas pu être supprimé. Écris à ben@kairocareer.app." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
