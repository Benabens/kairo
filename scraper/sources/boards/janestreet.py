"""Jane Street — le site maison, par le fichier que sa page « Open roles » charge.

`GET https://www.janestreet.com/jobs/main.json` rend toutes les annonces avec leur texte :
une requête, pas de détail. Ce que le board Greenhouse de l'entreprise ne dit pas, et que
ce fichier dit : la **disponibilité** (`Summer Internship`, `Full-Time: New Grad`,
`Full-Time: Experienced`). Le même intitulé existe sous les trois dans la même ville
(« Cybersecurity Engineer », New York) : le type entre donc dans le titre, sinon les trois
annonces partagent une seule empreinte et se recouvrent.

Lieux et adresses reprennent exactement ce que rendait le board Greenhouse (`ats:greenhouse:
janestreet`, que ce connecteur remplace) : les offres déjà au catalogue sont mises à jour en
place.
"""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlsplit

from ..base import RawOpportunity
from .core import BoardTarget, Stub, offer
from .http import PoliteHttp

PROVIDER = "janestreet"
_FEED = "https://www.janestreet.com/jobs/main.json"
_POSTING_RE = re.compile(r"/join-jane-street/(?:position|apply)/(\d+)")
_CITIES = {
    "NYC": "New York, New York, United States",
    "LDN": "London, England, United Kingdom",
    "HKG": "Hong Kong, Hong Kong",
    "SGP": "Singapore",
    "AMS": "Amsterdam, North Holland, Netherlands",
    "CHI": "Chicago, Illinois, United States",
    "ATX": "Austin, Texas, United States",
}
_AVAILABILITY = {
    "Summer Internship": ("Summer Internship", "Internship"),
    "Full-Time: New Grad": ("New Grad", "New Grad"),
}


def _stub(job: dict[str, Any]) -> Stub:
    posting = str(job["id"])
    label, employment = _AVAILABILITY.get(str(job.get("availability") or ""), ("", ""))
    position = str(job.get("position") or "").strip()
    city = str(job.get("city") or "").strip()
    return Stub(
        id=posting,
        title=f"{position} ({label})" if label else position,
        location=_CITIES.get(city, city),
        url=f"https://www.janestreet.com/join-jane-street/apply/{posting}?gh_jid={posting}",
        student=bool(label),
        raw={"overview": job.get("overview"), "employment_type": employment},
    )


def listing(http: PoliteHttp, target: BoardTarget) -> list[Stub]:
    return [_stub(job) for job in http.json(_FEED) if job.get("id") and job.get("position")]


def detail(http: PoliteHttp, target: BoardTarget, stub: Stub) -> RawOpportunity:
    return offer(
        target,
        title=stub.title,
        location=stub.location,
        url=stub.url,
        description=stub.raw.get("overview"),
        employment_type=str(stub.raw.get("employment_type") or ""),
    )


def posting_id(url: str) -> str | None:
    match = _POSTING_RE.search(urlsplit(url).path)
    return match.group(1) if match else None


def detect(url: str, html: str) -> dict[str, Any] | None:
    host = (urlsplit(url).hostname or "").lower()
    ours = host == "janestreet.com" or host.endswith(".janestreet.com")
    return {"slug": "open-roles", "params": {}} if ours else None
