"""Le job `lab_contact` (migration 211) : les deux passes, sans routage ni quota.

`llm_worker.run_lab_job` les appelle après avoir vérifié le routage (propriétaire → abonnement,
autre compte → API, jamais l'inverse), pris le job et, pour l'API, le quota du compte et les
plafonds AVANT chaque brouillon. Ici seulement ce que chaque passe lit et écrit :

- `papers_pass` : les responsables dont la personne a demandé les publications — OpenAlex lu par
  l'identifiant qu'elle a collé (un ORCID doit désigner UN auteur d'OpenAlex, sinon « ambiguous »),
  hôte fixe, publications remplacées ; aucune publication, ambiguïté ou panne : dit dans
  `papers_error`, rien d'effacé ;
- `drafts_pass` : les brouillons en file — le prompt ne porte que les publications choisies, les
  faits de la personne (profil et lignes non retirées de son CV, sans adresse, numéro ni lien) et
  la période qu'elle a donnée ; la réponse vérifiée par `lab_contact.validate_draft`, sinon
  « failed / rejected » et rien n'est montré.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from datetime import datetime
from urllib.parse import urlsplit

import lab_contact as lc
from requirements import parse_response

KIND = "lab_contact"
FACT_LINES = 14
FACT_LINE_MAX = 220
FACTS_MAX = 1800
DRAFTS_PER_PASS = 3
_LEVEL = {"bsc": "bachelor", "bsc_final": "dernière année de bachelor", "msc": "master",
          "phd": "doctorat", "highschool": "lycée"}  # fmt: skip
# Ce qui n'entre jamais dans un prompt : une adresse, un numéro, un lien.
_SCRUB = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+|https?://\S+|www\.\S+", re.I)


def _scrub(text: str) -> str:
    """Une ligne sans adresse, lien ni numéro (les dates et années restent)."""
    out = _SCRUB.sub(" ", text)
    for phone in lc.phones_in(out):
        out = out.replace(phone, " ")
    for link in lc.real_links_in(out):
        out = out.replace(link, " ")
    return out


def openalex_json(url: str) -> object:
    """Un appel à OpenAlex, poli (KairoBot, robots.txt, 1 requête/s) ; seul son hôte est permis,
    redirections comprises (l'adresse est déjà bâtie par `lab_contact.works_url`)."""
    from sources.boards.http import Blocked, PoliteHttp

    host = urlsplit(lc.OPENALEX).netloc

    def only_openalex(target: str) -> None:
        if urlsplit(target).netloc != host:
            raise Blocked(f"hôte refusé : {urlsplit(target).netloc}", "not_public")

    with PoliteHttp(guard=only_openalex) as http:
        return http.json(url)


def facts_of(client, user_id: str) -> str:
    """Les faits de la personne que le modèle peut lire : son école, son niveau, son année, et
    les lignes de son CV qu'elle a gardées (jamais l'en-tête : il n'est pas enregistré)."""
    out: list[str] = []
    rows = client.table("profile").select("*").eq("user_id", user_id).limit(1).execute().data
    p = rows[0] if rows else {}
    school = " ".join(str(p.get("school") or "").split())
    level = _LEVEL.get(str(p.get("study_level") or ""), "")
    year = p.get("study_year")
    head = ", ".join(
        x for x in (school, level, f"{year}e année" if isinstance(year, int) else "") if x
    )
    if head:
        out.append(head)
    lines = client.table("cv_line").select("kind,text,retired_at").eq("user_id", user_id).execute()
    for line in lines.data or []:
        if line.get("retired_at") or len(out) > FACT_LINES:
            continue
        text = " ".join(_scrub(str(line.get("text") or "")).split())[:FACT_LINE_MAX]
        if text:
            out.append(f"- {text}")
    return "\n".join(out)[:FACTS_MAX]


def papers_pass(client, user_id: str, *, get_json: Callable[[str], object], now: datetime) -> int:
    """Lit les publications demandées par le compte. Rend le nombre de responsables traités."""
    asked = (
        client.table("lab_contact")
        .select("id,author_ref,papers_requested_at")
        .eq("user_id", user_id)
        .execute()
        .data
        or []
    )
    done = 0
    for contact in asked:
        if not contact.get("papers_requested_at"):
            continue
        done += 1
        ref = lc.author_ref(contact.get("author_ref"))
        closing = {"papers_requested_at": None, "papers_at": now.isoformat()}
        if ref is None:
            client.table("lab_contact").update({**closing, "papers_error": "no_author"}).eq(
                "id", contact["id"]
            ).execute()
            continue
        try:
            if ref[0] == "orcid":
                # Un ORCID désigne UN auteur d'OpenAlex, sinon rien n'est lu (homonymes mêlés).
                ids = lc.author_ids(get_json(lc.author_url(ref)))
                if len(ids) != 1:
                    why = "ambiguous" if ids else "not_found"
                    client.table("lab_contact").update({**closing, "papers_error": why}).eq(
                        "id", contact["id"]
                    ).execute()
                    continue
                ref = ("openalex", ids[0])
            papers = lc.parse_works(get_json(lc.works_url(ref)))
        except Exception:  # noqa: BLE001 — une panne d'OpenAlex est dite, rien n'est effacé
            client.table("lab_contact").update({**closing, "papers_error": "error"}).eq(
                "id", contact["id"]
            ).execute()
            continue
        if not papers:
            client.table("lab_contact").update({**closing, "papers_error": "not_found"}).eq(
                "id", contact["id"]
            ).execute()
            continue
        try:
            _replace_papers(client, user_id, contact["id"], papers, now)
        except Exception:  # noqa: BLE001 — base qui refuse : dit, les publications d'avant restent
            client.table("lab_contact").update({**closing, "papers_error": "error"}).eq(
                "id", contact["id"]
            ).execute()
            continue
        client.table("lab_contact").update({**closing, "papers_error": None}).eq(
            "id", contact["id"]
        ).execute()
    return done


def _replace_papers(client, user_id: str, contact_id: str, papers, now: datetime) -> None:
    """Les nouvelles publications d'abord, puis le retrait des anciennes : une écriture refusée
    n'efface rien de ce qui était lu."""
    old = (
        client.table("lab_paper")
        .select("id,work_id")
        .eq("user_id", user_id)
        .eq("lab_contact_id", contact_id)
        .execute()
        .data
        or []
    )
    known = {r["work_id"]: r["id"] for r in old}
    fresh = [
        {
            "user_id": user_id,
            "lab_contact_id": contact_id,
            "work_id": p.work_id,
            "title": p.title,
            "year": p.year,
            "url": p.url,
            "venue": p.venue or None,
            "abstract": p.abstract or None,
            "position": i,
            "fetched_at": now.isoformat(),
        }
        for i, p in enumerate(papers)
    ]
    added = [row for row in fresh if row["work_id"] not in known]
    if added:
        client.table("lab_paper").insert(added).execute()
    for row in fresh:
        if row["work_id"] in known:
            client.table("lab_paper").update(
                {"position": row["position"], "fetched_at": row["fetched_at"]}
            ).eq("id", known[row["work_id"]]).execute()
    stale = [pid for wid, pid in known.items() if wid not in {r["work_id"] for r in fresh}]
    if stale:
        client.table("lab_paper").delete().in_("id", stale).execute()


def _close_draft(client, draft_id: str, fields: dict) -> None:
    """L'état final d'un brouillon. Une base qui refuse (texte trop long…) : « failed / error »,
    sans jamais faire tomber le job ni mettre le texte au journal."""
    try:
        client.table("lab_draft").update(fields).eq("id", draft_id).execute()
    except Exception:  # noqa: BLE001
        client.table("lab_draft").update({"status": "failed", "error": "error"}).eq(
            "id", draft_id
        ).execute()


def queued_drafts(client, user_id: str) -> list[dict]:
    rows = client.table("lab_draft").select("*").eq("user_id", user_id).execute().data or []
    return [r for r in rows if r.get("status") == "queued"]


def drafts_pass(
    client,
    user_id: str,
    *,
    complete: Callable[[str, str], str],
    now: datetime,
    model: str,
    limit: int = DRAFTS_PER_PASS,
    before_call: Callable[[], str | None] | None = None,
) -> list[str]:
    """Écrit au plus `limit` brouillons en file. `before_call` (quota, plafonds) rend la raison
    d'arrêter (`quota`, `cap`, `closed`) ou None. Rend les identifiants traités."""
    done: list[str] = []
    for draft in queued_drafts(client, user_id)[:limit]:
        if before_call is not None:
            stop = before_call()
            if stop:
                client.table("lab_draft").update({"status": "failed", "error": stop}).eq(
                    "id", draft["id"]
                ).execute()
                done.append(draft["id"])
                continue
        contacts = (
            client.table("lab_contact")
            .select("*")
            .eq("user_id", user_id)
            .eq("id", draft["lab_contact_id"])
            .execute()
            .data
        )
        papers_rows = (
            client.table("lab_paper")
            .select("*")
            .eq("user_id", user_id)
            .eq("lab_contact_id", draft["lab_contact_id"])
            .execute()
            .data
            or []
        )
        chosen = [r for w in draft.get("papers") or [] for r in papers_rows if r["work_id"] == w]
        if not contacts or not chosen:
            client.table("lab_draft").update({"status": "failed", "error": "error"}).eq(
                "id", draft["id"]
            ).execute()
            done.append(draft["id"])
            continue
        contact = contacts[0]
        papers = [
            lc.Paper(r["work_id"], r["title"], r.get("year"), r["url"], r.get("venue") or "",
                     r.get("abstract") or "")
            for r in chosen
        ]  # fmt: skip
        facts = facts_of(client, user_id)
        period = str(contact.get("period") or "été")
        prof = " ".join(x for x in (contact.get("first_name"), contact.get("last_name")) if x)
        system, user = lc.build_prompt(
            papers, facts=facts, period=period, prof=prof, language=contact.get("language") or "en"
        )
        try:
            result = lc.validate_draft(
                parse_response(complete(system, user)), papers, facts=facts, period=period
            )
        except lc.DraftRejected:
            client.table("lab_draft").update({"status": "failed", "error": "rejected"}).eq(
                "id", draft["id"]
            ).execute()
            done.append(draft["id"])
            continue
        except Exception:  # noqa: BLE001 — réponse illisible ou panne : dit, rien de montré
            client.table("lab_draft").update({"status": "failed", "error": "error"}).eq(
                "id", draft["id"]
            ).execute()
            done.append(draft["id"])
            continue
        _close_draft(
            client,
            draft["id"],
            {
                "status": "ready",
                "subject": result.subject,
                "body": result.body,
                "linkedin": result.linkedin,
                "cited": result.cited,
                "error": None,
                "model": model,
                "ready_at": now.isoformat(),
            },
        )
        done.append(draft["id"])
    return done
