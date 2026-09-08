"""Source complémentaire JSearch/RapidAPI, limitée et mesurée comme un pilote.

Elle ne remplace jamais les ATS ni JobSpy. Sans clé, elle se désactive sans
erreur. Avec une clé, elle exécute quatre requêtes par défaut sur un marché
tournant chaque jour, soit environ 120 appels par mois.
"""

from __future__ import annotations

import os
import re
from datetime import UTC, date, datetime
from typing import Any

import httpx

from .base import RawOpportunity, Source

_INTERN_RE = re.compile(
    r"(?i)(?<!\w)(intern(ship)?|stage|apprentice(ship)?|working student)(?!\w)"
)


def _amount(value: Any) -> int | None:
    try:
        return int(float(value)) if value is not None else None
    except (TypeError, ValueError):
        return None


def _posted_date(job: dict[str, Any]) -> str | None:
    iso = str(job.get("job_posted_at_datetime_utc") or "").strip()
    if iso:
        return iso[:10]
    timestamp = job.get("job_posted_at_timestamp")
    try:
        return datetime.fromtimestamp(float(timestamp), UTC).date().isoformat()
    except (TypeError, ValueError, OSError):
        return None


class JSearchSource(Source):
    name = "jsearch"

    def __init__(self, config: dict[str, Any], today: date | None = None) -> None:
        super().__init__()
        cfg = config.get("jsearch") or {}
        self.enabled = bool(cfg.get("enabled", True))
        self.host = str(cfg.get("host") or "jsearch.p.rapidapi.com").strip()
        self.timeout_seconds = float(cfg.get("timeout_seconds", 20))
        self.max_queries = max(1, min(6, int(cfg.get("max_queries_per_run", 6))))
        self.num_pages = max(1, min(20, int(cfg.get("num_pages", 1))))
        self.date_posted = str(cfg.get("date_posted") or "week")
        self.terms = [str(term).strip() for term in cfg.get("terms", []) if str(term).strip()]
        self.markets = [
            {
                "name": str(row.get("name") or "").strip(),
                "query_location": str(row.get("query_location") or row.get("name") or "").strip(),
                "country": str(row.get("country") or "us").strip().lower(),
            }
            for row in cfg.get("markets", [])
            if row.get("name")
        ]
        self.api_key = (
            os.environ.get("JSEARCH_API_KEY") or os.environ.get("RAPIDAPI_KEY") or ""
        ).strip()
        self.today = today or date.today()

    def _market_for_today(self) -> dict[str, str] | None:
        if not self.markets:
            return None
        # Avec sept marchés configurés : lundi→dimanche, cycle lisible dans les logs.
        return self.markets[(self.today.isoweekday() - 1) % len(self.markets)]

    def fetch(self) -> list[RawOpportunity]:
        if not self.enabled:
            self.stats = {"status": "disabled"}
            return []
        if not self.api_key:
            self.stats = {"status": "no_key", "queries": 0}
            return []
        market = self._market_for_today()
        if market is None or not self.terms:
            self.stats = {"status": "empty_config", "queries": 0}
            return []

        # Si le quota est inférieur au nombre de domaines, la fenêtre tourne
        # quotidiennement : cyber et quant ne sont jamais condamnés par l'ordre YAML.
        start = (self.today.toordinal() * self.max_queries) % len(self.terms)
        terms = [
            self.terms[(start + offset) % len(self.terms)]
            for offset in range(min(self.max_queries, len(self.terms)))
        ]
        out: list[RawOpportunity] = []
        successful = 0
        headers = {"x-rapidapi-key": self.api_key, "x-rapidapi-host": self.host}
        with httpx.Client(
            base_url=f"https://{self.host}",
            headers=headers,
            timeout=self.timeout_seconds,
            follow_redirects=True,
        ) as client:
            for term in terms:
                query = f"{term} in {market['query_location']}"
                try:
                    out.extend(self._fetch_query(client, query, market["country"]))
                    successful += 1
                except Exception as exc:  # noqa: BLE001 — un appel ne bloque pas le pilote
                    self.errors.append(
                        f"jsearch [{query}] — {type(exc).__name__}: {exc}"
                    )

        self.stats = {
            "status": "ok" if successful == len(terms) else "partial",
            "market": market["name"],
            "queries": len(terms),
            "successful_queries": successful,
            "raw": len(out),
        }
        return out

    def _fetch_query(
        self, client: httpx.Client, query: str, country: str
    ) -> list[RawOpportunity]:
        response = client.get(
            "/search",
            params={
                "query": query,
                "page": 1,
                "num_pages": self.num_pages,
                "date_posted": self.date_posted,
                "country": country,
            },
        )
        response.raise_for_status()
        payload = response.json()
        if str(payload.get("status") or "OK").upper() not in {"OK", "SUCCESS"}:
            raise RuntimeError(str(payload.get("message") or "réponse JSearch en échec"))
        return [row for job in payload.get("data", []) if (row := self._map_job(job))]

    @staticmethod
    def _map_job(job: dict[str, Any]) -> RawOpportunity | None:
        title = str(job.get("job_title") or "").strip()
        if not title:
            return None
        remote = bool(job.get("job_is_remote"))
        location_parts = [
            str(job.get(key) or "").strip()
            for key in ("job_city", "job_state", "job_country")
        ]
        location = ", ".join(dict.fromkeys(part for part in location_parts if part))
        if not location:
            location = "Remote" if remote else "Non précisé"
        employment = str(job.get("job_employment_type") or "")
        kind = "internship" if _INTERN_RE.search(f"{title} {employment}") else "job"
        publisher = str(job.get("job_publisher") or "unknown").strip().lower()
        return RawOpportunity(
            title=title,
            company=str(job.get("employer_name") or "(inconnu)").strip(),
            location=location,
            remote=remote,
            url=str(
                job.get("job_apply_link")
                or job.get("job_google_link")
                or job.get("job_offer_link")
                or ""
            ).strip(),
            description=str(job.get("job_description") or "").strip() or None,
            salary_min=_amount(job.get("job_min_salary")),
            salary_max=_amount(job.get("job_max_salary")),
            currency=str(job.get("job_salary_currency") or "").strip() or None,
            source=f"jsearch:{publisher}",
            posted_at=_posted_date(job),
            kind=kind,
        )
