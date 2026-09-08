"""Source MLH : hackathons des saisons courante et suivante (mlh.io).

Pages server-rendered avec microdata schema.org/Event — parsing par `itemprop`
(les classes CSS Tailwind du site sont instables, la microdata non). mlh.io
redirige vers www.mlh.com → follow_redirects obligatoire.
"""

from __future__ import annotations

from datetime import date

import httpx
from bs4 import BeautifulSoup

from .base import RawOpportunity, Source

_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)
_ONLINE = "https://schema.org/OnlineEventAttendanceMode"


class MLHSource(Source):
    name = "mlh"

    def fetch(self) -> list[RawOpportunity]:
        out: list[RawOpportunity] = []
        today = date.today().isoformat()
        year = date.today().year
        for season in (year, year + 1):
            try:
                out.extend(self._season(season, today))
            except Exception as exc:  # noqa: BLE001 — une saison qui plante ne bloque rien
                self.errors.append(f"mlh {season} — {type(exc).__name__}: {exc}")
        return out

    def _season(self, season: int, today: str) -> list[RawOpportunity]:
        r = httpx.get(
            f"https://mlh.io/seasons/{season}/events",
            headers={"User-Agent": _UA},
            timeout=15,
            follow_redirects=True,
        )
        r.raise_for_status()
        soup = BeautifulSoup(r.text, "html.parser")
        items: list[RawOpportunity] = []
        # bs4 lowercase les attributs HTML : itemType → itemtype.
        for card in soup.find_all("a", attrs={"itemtype": "https://schema.org/Event"}):

            def meta(prop: str, card=card) -> str | None:
                tag = card.find("meta", attrs={"itemprop": prop})
                return tag.get("content") if tag else None

            title_tag = card.find("h4")
            title = title_tag.get_text(strip=True) if title_tag else ""
            url = meta("url") or ""
            start = (meta("startDate") or "")[:10] or None
            end = (meta("endDate") or "")[:10] or start
            if not title or not url or (end and end < today):
                continue  # event passé (ou carte incomplète)

            place = card.find(attrs={"itemtype": "https://schema.org/Place"})
            if place:
                parts = []
                for prop in ("addressLocality", "addressRegion", "addressCountry"):
                    tag = place.find("meta", attrs={"itemprop": prop})
                    if tag and tag.get("content"):
                        parts.append(tag["content"])
                location = ", ".join(parts)
            else:
                location = "Online"

            items.append(
                RawOpportunity(
                    title=title,
                    company="MLH",
                    location=location,
                    remote=meta("eventAttendanceMode") == _ONLINE,
                    url=url,
                    description=f"Hackathon MLH · du {start} au {end}",
                    salary_min=None,
                    salary_max=None,
                    currency=None,
                    source="custom:mlh",
                    posted_at=None,
                    kind="hackathon",
                    # MLH ne fournit AUCUNE date limite d'inscription — la date de
                    # début d'événement n'est pas une deadline. On laisse NULL
                    # plutôt que d'inventer une échéance (la date reste en desc).
                    deadline=None,
                    starts_at=start,
                    ends_at=end,
                )
            )
        return items
