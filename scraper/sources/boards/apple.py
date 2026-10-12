"""Apple — jobs.apple.com, par les données que ses pages embarquent.

Pas d'API à appeler : chaque page porte ses données dans `window.__staticRouterHydrationData`.

- liste `GET https://jobs.apple.com/en-us/search?team=internships-STDNT-INTRN[&page=N]`, vingt
  résultats par page et le total (`totalRecords`) ; un poste ouvert dans deux villes y figure
  deux fois, sous le même numéro ;
- annonce `GET https://jobs.apple.com/en-us/details/<numéro>/<titre en clair>` : résumé,
  description, qualifications.

Le site n'a pas de robots.txt. On ne lit que l'équipe qu'Apple range lui-même chez les
étudiants, « Students: Internships » (99 annonces le 12/10/2026, sur 4 386). Paramètre
optionnel du registre : `teams`, pour en lire d'autres.
"""

from __future__ import annotations

import json
import re
from typing import Any
from urllib.parse import urlsplit

from ..base import RawOpportunity
from .core import BoardTarget, Stub, iso_date, offer
from .http import PoliteHttp

PROVIDER = "apple"
_HOST = "jobs.apple.com"
_SITE = f"https://{_HOST}/en-us"
_STUDENT_TEAMS = ("internships-STDNT-INTRN",)
_PAGE = 20
_MAX_PAGES = 50
_DATA_RE = re.compile(r'window\.__staticRouterHydrationData = JSON\.parse\("(.*?)"\);', re.S)
# `/details/<numéro>` — le site lie ses annonces par `<numéro>-<code du lieu>` : un poste
# ouvert dans deux villes a deux adresses et un seul numéro.
_JOB_RE = re.compile(r"/details/(\d+)(?:-\d+)?(?:/|$)")
# Blocs de texte d'une annonce, dans l'ordre où la page les affiche.
_TEXT_FIELDS = ("jobSummary", "description", "minimumQualifications", "preferredQualifications")


def _loaders(page: str) -> dict[str, Any]:
    """Les données d'une page : une chaîne JavaScript qui contient du JSON."""
    match = _DATA_RE.search(page)
    if not match:
        raise ValueError("apple : la page ne porte plus ses données")
    data = json.loads(json.loads(f'"{match.group(1)}"'))
    return data.get("loaderData") or {}


def _place(location: dict[str, Any]) -> str:
    name = str(location.get("name") or location.get("city") or "").strip()
    country = str(location.get("countryName") or "").strip()
    return f"{name}, {country}" if name and country and name != country else name or country


def _results(http: PoliteHttp, team: str) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    for page in range(1, _MAX_PAGES + 1):
        params = {"team": team} if page == 1 else {"team": team, "page": page}
        search = _loaders(http.get(f"{_SITE}/search", params=params).text).get("search") or {}
        batch = search.get("searchResults") or []
        results.extend(batch)
        if not batch or page * _PAGE >= int(search.get("totalRecords") or 0):
            break
    return results


def listing(http: PoliteHttp, target: BoardTarget) -> list[Stub]:
    stubs: dict[str, Stub] = {}
    for team in target.params.get("teams") or _STUDENT_TEAMS:
        for result in _results(http, str(team)):
            posting = str(result.get("positionId") or "")
            title = str(result.get("postingTitle") or "").strip()
            places = [p for p in (_place(loc) for loc in result.get("locations") or []) if p]
            if not posting or not title:
                continue
            known = stubs.get(posting)
            if known is not None:  # le même poste, dans une autre ville
                known.raw["other_locations"] += [p for p in places if p != known.location]
                continue
            name = str(result.get("transformedPostingTitle") or "").strip("/")
            stubs[posting] = Stub(
                id=posting,
                title=title,
                location=places[0] if places else "",
                url=f"{_SITE}/details/{posting}" + (f"/{name}" if name else ""),
                posted_at=iso_date(result.get("postDateInGMT")),
                student=True,
                raw={"other_locations": places[1:]},
            )
    return list(stubs.values())


def detail(http: PoliteHttp, target: BoardTarget, stub: Stub) -> RawOpportunity:
    job = (_loaders(http.get(stub.url).text).get("jobDetails") or {}).get("jobsData") or {}
    if not job:
        raise ValueError("apple : la page de l'annonce ne porte plus ses données")
    places = [p for p in (_place(loc) for loc in job.get("locations") or []) if p]
    return offer(
        target,
        title=str(job.get("postingTitle") or stub.title),
        location=stub.location or (places[0] if places else ""),
        url=stub.url,
        description="\n".join(str(job[key]) for key in _TEXT_FIELDS if job.get(key)),
        posted_at=iso_date(job.get("postingDateMeta")) or stub.posted_at,
        employment_type=str(job.get("employmentType") or ""),
        other_locations=stub.raw.get("other_locations") or places[1:],
    )


def _ours(url: str) -> bool:
    return (urlsplit(url).hostname or "").lower() == _HOST


def posting_id(url: str) -> str | None:
    match = _JOB_RE.search(urlsplit(url).path) if _ours(url) else None
    return match.group(1) if match else None


def detect(url: str, html: str) -> dict[str, Any] | None:
    return {"slug": _HOST, "params": {}} if _ours(url) else None
