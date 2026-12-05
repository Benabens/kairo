/** POST /api/support { message, page } → { ok } : « Un souci, une idée ? », envoyé à CONTACT_EMAIL. */
import { NextResponse } from "next/server";
import { sameOriginPost } from "@/lib/auth-link";
import { sendMail } from "@/lib/billing-mail";
import { billingIdentity } from "@/lib/billing-session";
import { CONTACT_EMAIL } from "@/lib/legal";
import { rateLimit, tooManyRequests } from "@/lib/rate-limit";
import { createServerSupabase } from "@/lib/supabase-server";
import { supportMail } from "@/lib/support";

export async function POST(request: Request): Promise<Response> {
  if (!sameOriginPost(request.headers)) return NextResponse.json({ error: "Requête refusée : elle ne vient pas de Kairo." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { message?: unknown; page?: unknown } | null;
  const sb = await createServerSupabase();
  const me = await billingIdentity(sb);
  if (!me) return NextResponse.json({ error: "Ta session a expiré : reconnecte-toi, puis renvoie ton message." }, { status: 401 });
  const out = supportMail({ message: body?.message, page: body?.page, email: me.email, userId: me.userId, userAgent: request.headers.get("user-agent") });
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: 400 });
  const limit = await rateLimit(sb, "support");
  if (!limit.allowed) return tooManyRequests(limit.retryAfter);
  const sent = await sendMail(CONTACT_EMAIL, out.mail, { replyTo: out.replyTo });
  if (!sent) {
    return NextResponse.json(
      { error: `Ton message n'est pas parti. Réessaie dans un moment, ou écris directement à ${CONTACT_EMAIL}.` },
      { status: 502 },
    );
  }
  return NextResponse.json({ ok: true });
}
