"""Source Devpost : hackathons ouverts/à venir via l'API JSON publique.

Les hackathons sont filtrés sur l'ensemble des domaines techniques du profil :
SWE, data/AI, cyber, fintech/quant, cloud, blockchain, robotique et deep tech.
`per_page` est plafonné serveur à 40 → pagination sur `meta.total_count`.
"""

from __future__ import annotations

import re
from datetime import datetime

import httpx

from .base import RawOpportunity, Source

_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)
_API = "https://devpost.com/api/hackathons"

# "Jul 13 - 21, 2026" | "May 19 - Aug 17, 2026" | "Aug 01, 2026" | "Dec 14, 2026 - Jan 10, 2027"
_DATE_RE = re.compile(
    r"^(?P<m1>[A-Z][a-z]{2}) (?P<d1>\d{1,2})(?:, (?P<y1>\d{4}))?"
    r"(?: - (?:(?P<m2>[A-Z][a-z]{2}) )?(?P<d2>\d{1,2}), )?(?:(?P<y2>\d{4}))?$"
)

_RELEVANT = re.compile(
    r"(?i)(?<!\w)(ai|ml|llm|machine.?learning|artificial intelligence|deep learning|"
    r"generative|agents?|data|computer vision|nlp|robot\w*|software|developer|coding|"
    r"cyber\w*|security|cryptograph\w*|privacy|fintech|finance|quant\w*|trading|"
    r"blockchain|web3|crypto\w*|cloud|devops|infrastructure|distributed|api|open source|"
    r"hardware|embedded|firmware|iot|quantum)(?!\w)"
)


def _parse_period(s: str) -> tuple[str | None, str | None]:
    m = _DATE_RE.match(s.strip())
    if not m or not (m["y1"] or m["y2"]):
        return None, None
    y2 = int(m["y2"] or m["y1"])
    y1 = int(m["y1"] or y2)
    start = datetime.strptime(f"{m['m1']} {m['d1']} {y1}", "%b %d %Y").date()
    if m["d2"]:
        end = datetime.strptime(f"{m['m2'] or m['m1']} {m['d2']} {y2}", "%b %d %Y").date()
    else:
        end = start
    return start.isoformat(), end.isoformat()


class DevpostSource(Source):
    name = "devpost"

    def fetch(self) -> list[RawOpportunity]:
        out: list[RawOpportunity] = []
        try:
            with httpx.Client(headers={"User-Agent": _UA}, timeout=15) as client:
                page = 1
                while True:
                    r = client.get(
                        _API,
                        params={
                            "status[]": ["upcoming", "open"],
                            "per_page": 40,  # cap serveur
                            "page": page,
                        },
                    )
                    r.raise_for_status()
                    data = r.json()
                    batch = data.get("hackathons", [])
                    if not batch:
                        break
                    out.extend(self._items(batch))
                    meta = data.get("meta", {})
                    if page * int(meta.get("per_page", 40)) >= int(meta.get("total_count", 0)):
                        break
                    page += 1
        except Exception as exc:  # noqa: BLE001 — la source ne fait jamais échouer le run
            self.errors.append(f"devpost — {type(exc).__name__}: {exc}")
        return out

    def _items(self, batch: list[dict]) -> list[RawOpportunity]:
        items: list[RawOpportunity] = []
        for h in batch:
            title = (h.get("title") or "").strip()
            themes = ", ".join(t.get("name", "") for t in h.get("themes", []))
            if not title or not _RELEVANT.search(f"{title} {themes}"):
                continue
            start, end = _parse_period(h.get("submission_period_dates") or "")
            loc = h.get("displayed_location") or {}
            # Le lieu inclut souvent le nom du venue (« India Community Centre,
            # Milpitas, CA ») qui piège les règles géo : on garde ville + région.
            location = loc.get("location") or "Online"
            parts = [p.strip() for p in location.split(",") if p.strip()]
            if len(parts) > 2:
                location = ", ".join(parts[-2:])
            prize = re.sub(r"<[^>]+>", "", h.get("prize_amount") or "")
            org = (h.get("organization_name") or "").strip()
            desc_bits = [b for b in (
                themes,
                f"Prix : {prize}" if prize else "",
                f"Soumissions : {h.get('submission_period_dates')}" if start else "",
            ) if b]
            items.append(
                RawOpportunity(
                    title=title,
                    company=org or "Devpost",
                    location=location,
                    remote=loc.get("icon") == "globe",
                    url=h.get("url") or "",
                    description=" — ".join(desc_bits) or None,
                    salary_min=None,
                    salary_max=None,
                    currency=None,
                    source="custom:devpost",
                    posted_at=None,
                    kind="hackathon",
                    # Un hackathon n'a pas de « date limite d'inscription » au sens
                    # de l'app (on rejoint jusqu'à la fin) : pas de deadline, pour
                    # ne pas inonder « Aujourd'hui ». La fenêtre de soumission
                    # reste visible dans la description ci-dessus.
                    deadline=None,
                    # Fenêtre de soumission = dates de l'événement (jamais la deadline).
                    starts_at=start,
                    ends_at=end,
                )
            )
        return items
