"""« Candidater » — planificateur : une offre Greenhouse → DOSSIER en base (relu dans l'app).

    uv run python apply_plan.py --opportunity <uuid>   # une offre (crée la candidature si besoin)
    uv run python apply_plan.py --queued               # tous les dossiers mis en file depuis l'app
    uv run python apply_plan.py --opportunity <uuid> --force    # ignore un fit_verdict hors_cible
    uv run python apply_plan.py --opportunity <uuid> --no-llm   # banque brute, sans claude-cli

Refuse une offre HORS CIBLE (fit_verdict : doctorat, pays du diplôme, dates impossibles) sauf
--force — « à risque » (visa, master « or equivalent »…) passe, raisons notées ; refuse un
doublon (autre candidature sur la même entreprise + intitulé). Écrit apply_status
drafted (champ requis manquant) ou ready, le dossier (sans donnée sensible) et son hash.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import uuid
from datetime import UTC, datetime

from dotenv import load_dotenv

import db
import fit
from apply import profile as prof
from apply.greenhouse import board_and_id, fetch_schema
from apply.planner import Planner, status_for
from scoring import llm, routing

_OPP = "id,title,company,location,url,source,kind,space,fit_verdict,fit_gaps"


def _norm(s: str | None) -> str:
    return re.sub(r"\s+", " ", (s or "").strip().lower())


def duplicate_of(client, opp: dict) -> dict | None:
    """Autre candidature sur la même entreprise + même intitulé (offre rescrapée sous une
    autre URL)."""
    rows = (
        client.table("opportunity")
        .select("id,title,company")
        .ilike("company", opp["company"])
        .neq("id", opp["id"])
        .limit(200)
        .execute()
        .data
    )
    same = [r["id"] for r in rows if _norm(r["title"]) == _norm(opp["title"])]
    if not same:
        return None
    apps = (
        client.table("application")
        .select("id,opportunity_id,apply_status,status")
        .in_("opportunity_id", same)
        .execute()
        .data
    )
    return apps[0] if apps else None


def eligibility(opp: dict) -> dict:
    gaps = opp.get("fit_gaps") or []
    reasons = fit.blocking_reasons(gaps) + [f"à risque : {r}" for r in fit.risk_reasons(gaps)]
    return {"verdict": opp.get("fit_verdict"), "reasons": reasons, "forced": False}


def plan_one(client, opp: dict, *, planner: Planner, force: bool, log=print) -> str:
    token, job_id = board_and_id(opp.get("source"), opp.get("url"))
    if not token or not job_id:
        log(
            f"  ✗ {opp['company']} — {opp['title']} : pas un job Greenhouse identifiable "
            f"(source={opp.get('source')}, url={opp.get('url')})"
        )
        return "skipped"
    elig = eligibility(opp)
    if elig["verdict"] == fit.HORS_CIBLE and not force:
        why = "; ".join(elig["reasons"]) or "fit_verdict"
        log(
            f"  ✗ {opp['company']} — {opp['title']} : HORS CIBLE ({why}) — "
            "relance avec --force pour passer outre"
        )
        return "blocked"
    elig["forced"] = bool(force and elig["verdict"] == fit.HORS_CIBLE)
    dup = duplicate_of(client, opp)
    if dup:
        log(
            f"  ✗ {opp['company']} — {opp['title']} : doublon — une candidature existe déjà "
            f"sur la même entreprise + intitulé (application {dup['id']})"
        )
        return "duplicate"
    schema = fetch_schema(token, job_id)
    dossier = planner.build(schema, token=token, job_id=job_id, eligibility=elig)
    status = status_for(dossier)
    existing = (
        client.table("application")
        .select("id,status")
        .eq("opportunity_id", opp["id"])
        .limit(1)
        .execute()
        .data
    )
    payload = {
        "apply_status": status,
        "dossier": dossier,
        "dossier_hash": dossier["hash"],
        "apply_error": None,
        "approved_at": None,
    }
    if existing:
        client.table("application").update(payload).eq("id", existing[0]["id"]).execute()
    else:
        client.table("application").insert(
            {"id": str(uuid.uuid4()), "opportunity_id": opp["id"], "status": "saved", **payload}
        ).execute()
    n_empty = len(dossier["empty"])
    log(
        f"  ✓ {opp['company']} — {opp['title']} : {status} · {len(dossier['fields'])} champs, "
        f"{n_empty} vide(s) à remplir par Ben, hash {dossier['hash'][:10]}"
    )
    for f in dossier["fields"]:
        if f["kind"] == "unknown" and f["required"]:
            log(f"      À REMPLIR (requis) : {f['label']}")
    return status


def main() -> None:
    load_dotenv(db.ROOT / ".env")
    ap = argparse.ArgumentParser(
        description="Prépare un dossier de candidature Greenhouse (relu dans l'app)."
    )
    ap.add_argument("--opportunity", help="id de l'offre")
    ap.add_argument(
        "--queued", action="store_true", help="toutes les candidatures apply_status = queued"
    )
    ap.add_argument("--force", action="store_true", help="passe outre un fit_verdict hors_cible")
    ap.add_argument(
        "--no-llm", action="store_true", help="ne pas adapter les textes libres (banque brute)"
    )
    ap.add_argument(
        "--dump", action="store_true", help="affiche le dossier JSON (sans l'écrire en base)"
    )
    args = ap.parse_args()
    if not args.opportunity and not args.queued:
        ap.error("--opportunity <uuid> ou --queued")

    profile = prof.load_profile()
    bank = prof.load_answer_bank()
    llm_client = None
    if not args.no_llm:
        # Backend de l'utilisateur (scoring/routing.py) : abonnement pour Ben, API pour un
        # tiers. Indisponible → banque brute, jamais de bascule vers un backend payant.
        try:
            route = routing.resolve_for_user(model=llm.default_model(), failure_mode="none")
            llm_client = route.client
        except routing.BackendUnavailable as e:
            print(f"  · {e} : textes libres = banque brute")
    planner = Planner(profile, bank, llm=llm_client)
    client = db.get_client()

    if args.opportunity:
        rows = client.table("opportunity").select(_OPP).eq("id", args.opportunity).execute().data
    else:
        apps = (
            client.table("application")
            .select("opportunity_id")
            .eq("apply_status", "queued")
            .execute()
            .data
        )
        ids = [a["opportunity_id"] for a in apps]
        rows = client.table("opportunity").select(_OPP).in_("id", ids).execute().data if ids else []
    if not rows:
        print("Rien à préparer.")
        return
    if args.dump:
        opp = rows[0]
        token, job_id = board_and_id(opp.get("source"), opp.get("url"))
        dossier = planner.build(
            fetch_schema(token, job_id), token=token, job_id=job_id, eligibility=eligibility(opp)
        )
        json.dump(dossier, sys.stdout, ensure_ascii=False, indent=1)
        print()
        return
    missing = [p for p in prof.missing_fields(profile) if not p.startswith("eeo")]
    print(
        f"▸ {len(rows)} offre(s) à préparer — profil {prof.PROFILE_PATH.name}, "
        f"{len(bank)} bloc(s) de réponses, LLM {'claude-cli' if llm_client else 'non'}"
    )
    print(f"  ⚠ profil : {', '.join(missing) or 'complet'}")
    for opp in rows:
        plan_one(client, opp, planner=planner, force=args.force)
    print(
        f"Terminé {datetime.now(UTC):%H:%M}Z — relis et valide dans l'app "
        "(fiche de l'offre → Dossier de candidature)."
    )


if __name__ == "__main__":
    main()
