"""tal.net (Oleeo) — sites de candidature `<client>.tal.net` (campus de Morgan Stanley).

Pas d'API : la liste et l'annonce sont des pages HTML.

- liste `GET https://<host><base>/candidate/jobboard/vacancy/<board>/adv/?start=N`, cinquante
  lignes par page, jusqu'à la page vide ;
- annonce : le lien de la ligne, sans son segment `xf-…` (un jeton propre à la visite).

Paramètres du registre : `host`, `base` (`/vx/lang-en-GB/mobile-0/brand-2` chez Morgan
Stanley), `board` (le numéro du tableau d'offres : 1 = « Global Programs » ; le tableau 2,
« Campus Events », liste des événements et n'est pas collecté).

Le site demande dix secondes entre deux requêtes (`Crawl-delay`) : le client poli les tient.
Un site tal.net protégé par un défi anti-robot (Jefferies) n'est pas collecté.
"""

from __future__ import annotations

import html
import re
from typing import Any
from urllib.parse import urlsplit

from ..base import RawOpportunity
from .core import BoardTarget, Stub, offer
from .http import PoliteHttp

PROVIDER = "talnet"
_PAGE = 50
_MAX_PAGES = 40
_ROW_RE = re.compile(r'<tr[^>]*class="[^"]*\bsearch_res\b[^"]*".*?</tr>', re.S)
_LINK_RE = re.compile(r'<a class="subject" href="([^"]+)"', re.S)
_CELL_RE = re.compile(r'<td class="comm_list_tbody">(.*?)</td>', re.S)
_FIELD_RE = re.compile(
    r'<span class="hform_lbl_text"\s*>(.*?)</span>.*?'
    r'<div[^>]*class="form-control-static"[^>]*>(.*?)</div>\s*</div>\s*</div>',
    re.S,
)
_SESSION_RE = re.compile(r"/xf-[0-9a-f]+(?=/)")
_OPP_RE = re.compile(r"/opp/(\d+)(?:-|/|$)")
_BOARD_RE = re.compile(r"^(?P<base>/vx(?:/[\w-]+)*?)/candidate/jobboard/vacancy/(?P<board>\d+)")
_SPACE_RE = re.compile(r"\s+")


def _text(fragment: str) -> str:
    return _SPACE_RE.sub(" ", html.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


def _attribute(row: str, name: str) -> str:
    match = re.search(rf'{name}="([^"]*)"', row)
    return html.unescape(match.group(1)).strip() if match else ""


def listing(http: PoliteHttp, target: BoardTarget) -> list[Stub]:
    params = target.params
    board = f"https://{params['host']}{params['base']}/candidate/jobboard/vacancy"
    url = f"{board}/{params.get('board', 1)}/adv/"
    stubs: dict[str, Stub] = {}
    for page in range(_MAX_PAGES):
        response = http.get(url, params={"start": page * _PAGE})
        response.raise_for_status()
        new = 0
        for row in _ROW_RE.findall(response.text):
            posting, link = _attribute(row, "data-oppid"), _LINK_RE.search(row)
            if not posting or not link or posting in stubs:
                continue
            cells = _CELL_RE.findall(row)
            stubs[posting] = Stub(
                id=posting,
                title=_attribute(row, "data-title"),
                location=_text(cells[-1]) if len(cells) > 1 else "",
                url=_SESSION_RE.sub("", html.unescape(link.group(1))),
            )
            new += 1
        if not new:
            break
    return list(stubs.values())


def detail(http: PoliteHttp, target: BoardTarget, stub: Stub) -> RawOpportunity:
    response = http.get(stub.url)
    response.raise_for_status()
    fields = {_text(label).lower(): value for label, value in _FIELD_RE.findall(response.text)}
    employment = " ".join(
        _text(fields[name]) for name in ("job level", "program") if name in fields
    )
    return offer(
        target,
        title=stub.title,
        location=_text(fields.get("city", "")) or stub.location,
        url=stub.url,
        description=fields.get("job description"),
        employment_type=employment,
    )


def posting_id(url: str) -> str | None:
    parts = urlsplit(url)
    if not (parts.hostname or "").lower().endswith(".tal.net"):
        return None
    match = _OPP_RE.search(parts.path)
    return match.group(1) if match else None


def detect(url: str, html_page: str) -> dict[str, Any] | None:
    """Un tableau d'offres tal.net : `https://<client>.tal.net/vx/…/candidate/jobboard/
    vacancy/<n>/adv/`. Le segment de session `xf-…` est ôté."""
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    board = _BOARD_RE.match(_SESSION_RE.sub("", parts.path))
    if not host.endswith(".tal.net") or not board:
        return None
    number = int(board.group("board"))
    return {
        "slug": f"{host}/{number}",
        "params": {"host": host, "base": board.group("base"), "board": number},
    }
