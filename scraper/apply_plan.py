"""« Candidater » — planificateur : une offre Greenhouse → DOSSIER en base (relu dans l'app).

    uv run python apply_plan.py --opportunity <uuid>   # une offre (crée la candidature si besoin)
    uv run python apply_plan.py --queued               # tous les dossiers mis en file depuis l'app
    uv run python apply_plan.py --opportunity <uuid> --force    # ignore un fit_verdict hors_cible
    uv run python apply_plan.py --opportunity <uuid> --no-llm   # banque brute, sans claude-cli
    uv run python apply_plan.py --refresh              # re-prépare si le profil local a changé
    uv run python apply_plan.py --restore <application> # remet le dossier d'avant la re-préparation

Refuse une offre HORS CIBLE (fit_verdict : doctorat, pays du diplôme, dates impossibles) sauf
--force — « à risque » (visa, master « or equivalent »…) passe, raisons notées ; refuse un
doublon (autre candidature sur la même entreprise + intitulé). Écrit apply_status
drafted (champ requis manquant) ou ready, le dossier et son hash.

Replanifier un dossier existant ne détruit RIEN (incident du 01/10/2026) :
- il reste sur SON formulaire (`dossier.job`), même si l'URL de l'offre pointe ailleurs ;
- les valeurs saisies ou corrigées par Ben, ses réponses sensibles et ses cases
  d'attestation sont gardées ; si le formulaire a changé, elles suivent le libellé de leur
  question, et celles qui n'ont plus de question restent dans `dossier.unplaced` ;
- dès que quelque chose change, le dossier d'avant est copié dans `dossier_previous`
  (migration 027 ; à défaut, un fichier dans apply/backups/) — `--restore` le remet ;
- s'il avait été validé et que rien ne change, il le reste ; sinon il repasse « à valider ».
`--refresh` le fait pour chaque dossier non envoyé dont l'empreinte du profil local
(`profile_fingerprint`) n'est plus la bonne. Aucune réponse sensible dans la sortie.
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
import personal
from apply import profile as prof
from apply.greenhouse import board_and_id, fetch_schema
from apply.planner import Planner, dossier_hash, status_for
from scoring import llm, routing

_OPP = "id,title,company,location,url,source,kind,space,fit_verdict,fit_gaps"
# Copies locales d'un dossier remplacé, quand la colonne `dossier_previous` manque (gitignoré).
BACKUPS = prof.PROFILE_PATH.parent / "backups"


def _norm(s: str | None) -> str:
    return re.sub(r"\s+", " ", (s or "").strip().lower())


def duplicate_of(client, opp: dict, *, user_id: str | None = None) -> dict | None:
    """Autre candidature sur la même entreprise + même intitulé (offre rescrapée sous une
    autre URL). `user_id` : parmi les candidatures de CE compte seulement (cloud) — celle
    d'un autre utilisateur n'est pas un doublon."""
    rows = (
        client.table(personal.VIEW)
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
        .eq("user_id", user_id or personal.user_of(client))
        .in_("opportunity_id", same)
        .execute()
        .data
    )
    return apps[0] if apps else None


def eligibility(opp: dict) -> dict:
    gaps = opp.get("fit_gaps") or []
    reasons = fit.blocking_reasons(gaps) + [f"à risque : {r}" for r in fit.risk_reasons(gaps)]
    return {"verdict": opp.get("fit_verdict"), "reasons": reasons, "forced": False}


def pinned_job(
    previous: dict | None, token: str, job_id: str, opp: dict, log=print
) -> tuple[str, str]:
    """Formulaire d'un dossier EXISTANT : le sien (`dossier.job`), pas celui de l'URL du jour.

    Le catalogue peut fusionner deux annonces de même titre et même lieu (stage et poste
    « Software Engineer » de Londres chez Jane Street) : l'URL de l'offre alterne alors d'un
    scan à l'autre. Suivre cette URL changeait le formulaire sous les réponses de Ben
    (incident du 01/10). Pour changer de formulaire : abandonner le dossier dans l'app."""
    job = ((previous or {}).get("dossier") or {}).get("job") or {}
    own_token, own_id = job.get("board"), str(job.get("gh_id") or "")
    if not own_token or not own_id or (own_token, own_id) == (token, job_id):
        return token, job_id
    log(
        f"  ⚠ {opp['company']} — {opp['title']} : l'annonce du catalogue pointe maintenant "
        f"vers le formulaire {job_id} ; le dossier reste sur le sien ({own_id})"
    )
    return own_token, own_id


def plan_one(
    client,
    opp: dict,
    *,
    planner: Planner,
    force: bool,
    log=print,
    application: dict | None = None,
    user_id: str | None = None,
) -> str:
    """Prépare le dossier d'une offre. `application` : la candidature à préparer, quand
    l'appelant la connaît (cloud : celle du travail demandé, jamais « celle de l'offre »,
    qui serait celle de n'importe quel compte) ; `user_id` : son utilisateur."""
    token, job_id = board_and_id(opp.get("source"), opp.get("url"))
    if not token or not job_id:
        log(
            f"  ✗ {opp['company']} — {opp['title']} : pas un job Greenhouse identifiable "
            f"(source={opp.get('source')}, url={opp.get('url')})"
        )
        return "skipped"
    existing = (
        [application]
        if application is not None
        else (
            client.table("application")
            .select("id,status,apply_status,dossier,dossier_hash,approved_at")
            .eq("user_id", user_id or personal.user_of(client))
            .eq("opportunity_id", opp["id"])
            .limit(1)
            .execute()
            .data
        )
    )
    previous = existing[0] if existing else None
    token, job_id = pinned_job(previous, token, job_id, opp, log)
    # Un dossier déjà forcé par Ben le reste à la re-préparation.
    was_forced = ((previous or {}).get("dossier") or {}).get("eligibility", {}).get("forced")
    force = force or bool(was_forced)
    elig = eligibility(opp)
    if elig["verdict"] == fit.HORS_CIBLE and not force:
        why = "; ".join(elig["reasons"]) or "fit_verdict"
        log(
            f"  ✗ {opp['company']} — {opp['title']} : HORS CIBLE ({why}) — "
            "relance avec --force pour passer outre"
        )
        return "blocked"
    elig["forced"] = bool(force and elig["verdict"] == fit.HORS_CIBLE)
    dup = duplicate_of(client, opp, user_id=user_id)
    if dup:
        log(
            f"  ✗ {opp['company']} — {opp['title']} : doublon — une candidature existe déjà "
            f"sur la même entreprise + intitulé (application {dup['id']})"
        )
        return "duplicate"
    try:
        schema = fetch_schema(token, job_id)
    except Exception as exc:  # noqa: BLE001 — annonce retirée, réseau coupé : on n'écrit rien
        log(
            f"  ✗ {opp['company']} — {opp['title']} : formulaire {job_id} injoignable "
            f"({type(exc).__name__}) — dossier laissé tel quel"
        )
        return "unreachable"
    dossier = planner.build(
        schema,
        token=token,
        job_id=job_id,
        eligibility=elig,
        previous=(previous or {}).get("dossier"),
    )
    payload = replan_payload(dossier, previous)
    status = payload["apply_status"]
    if existing:
        was_approved = previous.get("apply_status") == "approved"
        save_replan(client, existing[0]["id"], payload, log)
        if was_approved and status != "approved":
            note_revalidation(client, existing[0]["id"], status, log, user_id=user_id)
    else:
        client.table("application").insert(
            {
                "id": str(uuid.uuid4()),
                "user_id": user_id or personal.user_of(client),
                "opportunity_id": opp["id"],
                "status": "saved",
                **payload,
            }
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


def _content(dossier: dict | None) -> list:
    """Ce que Ben lit et valide dans un dossier : son formulaire, chaque valeur, ce qui
    vient de lui, ses réponses restées sans question, le dernier essai à blanc."""
    d = dossier or {}
    return [
        (d.get("job") or {}).get("gh_id"),
        (d.get("runner") or {}).get("at"),
        [(f.get("key"), f.get("value"), bool(f.get("edited"))) for f in d.get("fields") or []],
        [(u.get("key"), u.get("value")) for u in d.get("unplaced") or []],
    ]


def _sensitive_answers(dossier: dict | None) -> list:
    fields = (dossier or {}).get("fields") or []
    return [(f.get("key"), f.get("value")) for f in fields if f.get("kind") == "sensitive"]


def _required_empty(dossier: dict | None) -> set[str]:
    """Questions requises encore vides (miroir de planner.status_for)."""
    return {
        f["key"]
        for f in (dossier or {}).get("fields") or []
        if status_for({"fields": [f]}) == "drafted"
    }


MASK = "•••"


def masked(dossier: dict) -> dict:
    """Le dossier tel qu'on peut l'AFFICHER (terminal, journal) : sans réponse sensible."""

    def hide(f: dict) -> dict:
        return {**f, "value": MASK} if f.get("kind") == "sensitive" and f.get("value") else f

    out = {**dossier, "fields": [hide(f) for f in dossier.get("fields") or []]}
    if dossier.get("unplaced"):
        out["unplaced"] = [hide(u) for u in dossier["unplaced"]]
    return out


def replan_payload(dossier: dict, previous: dict | None) -> dict:
    """Colonnes à écrire pour un dossier (re)préparé. Un dossier VALIDÉ dont le contenu
    n'a pas bougé reste validé ; sinon il repasse drafted / ready (validation à refaire).

    Dès que la re-préparation change quoi que ce soit, le dossier d'avant part dans
    `dossier_previous` (avec son statut) AVANT d'être remplacé : une replanification ne
    détruit plus rien. Rien n'a changé : la copie précédente n'est pas touchée."""
    before = (previous or {}).get("dossier")
    # Le hash ignore les réponses sensibles (il finit dans les journaux) : elles sont
    # comparées à part. Ce que Ben a validé dans la fiche, c'est aussi elles. Une question
    # devenue requise (relevé de la page) et vide défait aussi la validation, même si
    # aucune valeur n'a bougé.
    still_approved = bool(
        previous
        and previous.get("apply_status") == "approved"
        and previous.get("dossier_hash") == dossier_hash(dossier)
        and _sensitive_answers(before) == _sensitive_answers(dossier)
        and _required_empty(dossier) <= _required_empty(before)
    )
    payload = {
        "apply_status": "approved" if still_approved else status_for(dossier),
        "dossier": dossier,
        "dossier_hash": dossier["hash"],
        "apply_error": None,
        "approved_at": previous.get("approved_at") if still_approved else None,
    }
    if before and _content(before) != _content(dossier):
        payload["dossier_previous"] = {
            "replaced_at": datetime.now(UTC).isoformat(timespec="seconds"),
            "apply_status": previous.get("apply_status"),
            "dossier_hash": previous.get("dossier_hash"),
            "approved_at": previous.get("approved_at"),
            "dossier": before,
        }
    return payload


def save_replan(client, application_id: str, payload: dict, log=print) -> None:
    """Écrit le dossier re-préparé. Sans la colonne `dossier_previous` (migration 027 pas
    encore appliquée), la copie du dossier d'avant va dans un fichier local : jamais perdue."""
    try:
        client.table("application").update(payload).eq("id", application_id).execute()
    except Exception as exc:  # noqa: BLE001 — seul le cas « colonne absente » est rattrapé
        copy = payload.get("dossier_previous")
        if copy is None or "dossier_previous" not in str(exc):
            raise
        BACKUPS.mkdir(parents=True, exist_ok=True)
        path = BACKUPS / f"{application_id[:8]}-{datetime.now():%Y%m%d-%H%M%S}.json"
        path.write_text(json.dumps(copy, ensure_ascii=False, indent=1), encoding="utf-8")
        log(f"  · colonne dossier_previous absente (migration 027) : copie d'avant dans {path}")
        rest = {k: v for k, v in payload.items() if k != "dossier_previous"}
        client.table("application").update(rest).eq("id", application_id).execute()


def note_revalidation(
    client,
    application_id: str,
    status: str,
    log=print,
    note: str = "Dossier re-préparé : des réponses ont changé, à relire et revalider.",
    user_id: str | None = None,
) -> None:
    """Un dossier VALIDÉ que la re-préparation renvoie à la validation : l'étape est inscrite
    au parcours de la candidature (migration 022), sinon la fiche passe de « validé » à
    « à valider » sans dire pourquoi. Jamais bloquant, aucune valeur dans la note."""
    step = f"prep_{status}"
    try:
        client.table("application_event").insert(
            {
                "application_id": application_id,
                "step": step,
                "source": "runner",
                "note": note,
                **({"user_id": user_id} if user_id else {}),
            }
        ).execute()
        client.table("application").update({"current_step": step}).eq(
            "id", application_id
        ).execute()
    except Exception as exc:  # noqa: BLE001 — table absente, base injoignable : pas bloquant
        log(f"  · parcours non mis à jour ({type(exc).__name__})")


def restore_previous(client, application_id: str, log=print) -> bool:
    """Remet le dossier d'avant la dernière re-préparation (`dossier_previous`) avec son
    statut ; le dossier remplacé prend sa place dans la copie : l'échange se défait."""
    rows = (
        client.table("application")
        .select("id,apply_status,dossier,dossier_hash,approved_at,dossier_previous")
        .eq("user_id", personal.user_of(client))
        .eq("id", application_id)
        .limit(1)
        .execute()
        .data
    )
    current = rows[0] if rows else {}
    copy = current.get("dossier_previous") or {}
    if not copy.get("dossier"):
        log(f"  ✗ {application_id} : aucune copie d'un dossier précédent à remettre")
        return False
    client.table("application").update(
        {
            "dossier": copy["dossier"],
            "dossier_hash": copy.get("dossier_hash"),
            "apply_status": copy.get("apply_status") or status_for(copy["dossier"]),
            "approved_at": copy.get("approved_at"),
            "apply_error": None,
            "dossier_previous": {
                "replaced_at": datetime.now(UTC).isoformat(timespec="seconds"),
                "apply_status": current.get("apply_status"),
                "dossier_hash": current.get("dossier_hash"),
                "approved_at": current.get("approved_at"),
                "dossier": current.get("dossier"),
            },
        }
    ).eq("id", application_id).execute()
    log(f"  ✓ {application_id} : dossier du {copy.get('replaced_at', '?')} remis en place")
    return True


def stale_applications(client, fingerprint: str) -> list[dict]:
    """Candidatures dont le dossier (non envoyé) a été préparé avec un autre profil local."""
    rows = (
        client.table("application")
        .select("id,opportunity_id,apply_status,dossier")
        .eq("user_id", personal.user_of(client))
        .in_("apply_status", ["drafted", "ready", "approved", "needs_human", "failed"])
        .execute()
        .data
    )
    return [
        r
        for r in rows
        if r.get("dossier") and (r["dossier"].get("profile_fingerprint") != fingerprint)
    ]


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
    ap.add_argument(
        "--refresh",
        action="store_true",
        help="re-prépare les dossiers non envoyés dont le profil local a changé",
    )
    ap.add_argument(
        "--restore",
        metavar="APPLICATION",
        help="remet le dossier d'avant la dernière re-préparation de cette candidature",
    )
    args = ap.parse_args()
    if args.restore:
        restore_previous(db.get_client(), args.restore)
        return
    if not args.opportunity and not args.queued and not args.refresh:
        ap.error("--opportunity <uuid>, --queued, --refresh ou --restore <application>")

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

    if args.refresh:
        stale = stale_applications(client, prof.fingerprint(profile))
        ids = [a["opportunity_id"] for a in stale]
        rows = client.table(personal.VIEW).select(_OPP).in_("id", ids).execute().data if ids else []
        if not rows:
            print("Dossiers à jour : aucun à re-préparer.")
            return
        print(f"▸ {len(rows)} dossier(s) préparé(s) avec un ancien profil local : re-préparation")
    elif args.opportunity:
        rows = client.table(personal.VIEW).select(_OPP).eq("id", args.opportunity).execute().data
    else:
        apps = (
            client.table("application")
            .select("opportunity_id")
            .eq("user_id", personal.user_of(client))
            .eq("apply_status", "queued")
            .execute()
            .data
        )
        ids = [a["opportunity_id"] for a in apps]
        rows = client.table(personal.VIEW).select(_OPP).in_("id", ids).execute().data if ids else []
    if not rows:
        print("Rien à préparer.")
        return
    if args.dump:
        opp = rows[0]
        token, job_id = board_and_id(opp.get("source"), opp.get("url"))
        dossier = planner.build(
            fetch_schema(token, job_id), token=token, job_id=job_id, eligibility=eligibility(opp)
        )
        json.dump(masked(dossier), sys.stdout, ensure_ascii=False, indent=1)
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
