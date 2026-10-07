/**
 * "Scanner maintenant" : déclenche le workflow GitHub Actions `scrape.yml`
 * (workflow_dispatch) via l'API GitHub. Le token reste STRICTEMENT côté
 * serveur ; sans token, mode dégradé explicite (jamais d'erreur muette).
 *
 * Réservé au PROPRIÉTAIRE (`kairo_is_owner()`, demandé à la base) : le scan tourne
 * sur le dépôt et les quotas de Ben — un autre compte ne le déclenche jamais.
 */
import { NextResponse } from "next/server";
import { devAuthEnabled } from "@/lib/dev-auth";
import { isOwner } from "@/lib/owner";
import { rateLimit } from "@/lib/rate-limit";
import { supabaseConfigured } from "@/lib/supabase";
import { createServerSupabase } from "@/lib/supabase-server";

const WORKFLOW = "scrape.yml";

export async function POST(request: Request): Promise<NextResponse> {
  // Bypass dev local : l'utilisateur "dev" est considéré authentifié (sinon
  // getUser renverrait null → 401). Sauté de force en prod et hors hôte local
  // (devAuthEnabled) : exposé sur le réseau, le dispatch exige une session.
  if (!devAuthEnabled(request.headers.get("host"))) {
    // Sans Supabase il n'y a AUCUNE authentification possible : on refuse le
    // dispatch (sinon un GITHUB_TOKEN présent serait déclenchable par n'importe qui).
    if (!supabaseConfigured) {
      return NextResponse.json({
        status: "degraded",
        message: "Mode démo (Supabase non configuré) — pas de déclenchement distant.",
      });
    }
    const supabase = await createServerSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json(
        { status: "error", message: "Non authentifié." },
        { status: 401 },
      );
    }
    if (!(await isOwner(supabase))) {
      return NextResponse.json(
        { status: "error", message: "Le scan est lancé par Kairo chaque matin : rien à déclencher ici." },
        { status: 403 },
      );
    }
    const limit = await rateLimit(supabase, "scan");
    if (!limit.allowed) {
      return NextResponse.json(
        { status: "error", message: "Un scan vient déjà d'être lancé. Réessaie dans une heure." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfter) } },
      );
    }
  }

  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO ?? "Benabens/kairo";
  if (!token) {
    return NextResponse.json({
      status: "degraded",
      message:
        "Déclenchement distant non configuré (GITHUB_TOKEN absent côté serveur). " +
        "Lance le scan depuis l'onglet Actions de GitHub, ou ajoute le token dans .env.local.",
    });
  }

  const res = await fetch(
    `https://api.github.com/repos/${repo}/actions/workflows/${WORKFLOW}/dispatches`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({ ref: "main" }),
    },
  );

  if (res.status === 204) {
    return NextResponse.json({
      status: "launched",
      message: "Scan lancé sur GitHub Actions — nouvelles offres en base d'ici ~15 min.",
    });
  }
  const body = (await res.text()).slice(0, 140);
  return NextResponse.json(
    {
      status: "error",
      message: `GitHub a refusé le déclenchement (${res.status}) : ${body}`,
    },
    { status: 502 },
  );
}
