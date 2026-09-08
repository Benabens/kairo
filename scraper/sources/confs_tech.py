"""Source confs.tech : conférences CS/engineering depuis le repo open source
tech-conferences/conference-data (JSON brut via CDN raw.githubusercontent.com,
pas de rate limit API).

Les topics couvrent data, langages/systèmes, cyber, cloud/DevOps/SRE, mobile,
réseau, IoT et open source. `general` reste filtré par mots-clés. Les fichiers
annuels gardent tout l'historique → filtre sur endDate ≥ aujourd'hui, et un
topic/année absent répond 404 (normal, toléré).
"""

from __future__ import annotations

import re
from datetime import date

import httpx

from .base import RawOpportunity, Source

_RAW = (
    "https://raw.githubusercontent.com/tech-conferences/conference-data"
    "/main/conferences/{year}/{topic}.json"
)
_TOPICS = (
    "android",
    "api",
    "clojure",
    "cpp",
    "data",
    "devops",
    "dotnet",
    "general",
    "graphql",
    "groovy",
    "ios",
    "iot",
    "java",
    "javascript",
    "kotlin",
    "networking",
    "opensource",
    "performance",
    "python",
    "rust",
    "security",
    "sre",
    "testing",
    "typescript",
)
_GENERAL_RELEVANT = re.compile(
    r"(?i)(?<!\w)(ai|ml|machine.?learning|artificial|genai|llm|data|security|cyber|"
    r"software|developer|cloud|devops|sre|infrastructure|systems|quantum|robot)(?!\w)"
)


class ConfsTechSource(Source):
    name = "confs.tech"

    def fetch(self) -> list[RawOpportunity]:
        out: list[RawOpportunity] = []
        seen: set[tuple[str, str]] = set()
        today = date.today().isoformat()
        year = date.today().year
        with httpx.Client(timeout=15, follow_redirects=True) as client:
            for y in (year, year + 1):
                for topic in _TOPICS:
                    try:
                        resp = client.get(_RAW.format(year=y, topic=topic))
                        if resp.status_code == 404:
                            continue  # topic pas encore créé pour cette année
                        resp.raise_for_status()
                        # Le parsing reste DANS le try : une entrée malformée du
                        # repo communautaire ne doit pas tuer le run quotidien.
                        out.extend(self._items(resp.json(), topic, today, seen))
                    except Exception as exc:  # noqa: BLE001
                        self.errors.append(f"confs.tech {y}/{topic} — {type(exc).__name__}: {exc}")
                        continue
        return out

    def _items(
        self,
        entries: list[dict],
        topic: str,
        today: str,
        seen: set[tuple[str, str]],
    ) -> list[RawOpportunity]:
        items: list[RawOpportunity] = []
        for e in entries:
            name = (e.get("name") or "").strip()
            start = e.get("startDate") or ""
            end = e.get("endDate") or start
            if not name or not start or end < today:
                continue  # conf passée (ou entrée incomplète)
            if topic == "general" and not _GENERAL_RELEVANT.search(name):
                continue
            key = (name.lower(), start)
            if key in seen:
                continue  # doublon inter-topics
            seen.add(key)

            online = bool(e.get("online"))
            city, country = e.get("city"), e.get("country")
            if city and country:
                location = f"{city}, {country}" + (" (hybride)" if online else "")
            else:
                location = "Online" if online else (country or "?")

            # La seule vraie « date limite » d'une conférence est le CFP (call for
            # papers). Le début de conférence n'est PAS une deadline → on ne
            # renseigne `deadline` que si un CFP encore ouvert existe, sinon NULL.
            cfp = e.get("cfpEndDate")
            cfp_open = bool(cfp and cfp >= today)
            desc_bits = [f"Conférence · du {start} au {end}"]
            if cfp_open:
                desc_bits.append(f"CFP ouvert jusqu'au {cfp}")
            items.append(
                RawOpportunity(
                    title=name,
                    company=name,
                    location=location,
                    remote=online and not city,
                    url=e.get("url") or "",
                    description=" · ".join(desc_bits),
                    salary_min=None,
                    salary_max=None,
                    currency=None,
                    source="custom:confs.tech",
                    posted_at=None,
                    kind="conference",
                    deadline=cfp if cfp_open else None,
                    starts_at=start,
                    ends_at=end,
                )
            )
        return items
