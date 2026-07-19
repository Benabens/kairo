"""Source JobSpy : jobs & stages depuis Indeed, LinkedIn, Glassdoor, Google Jobs.

Paramétrée par `config.yaml` (mots-clés, localisations, types). Chaque couple
(requête × localisation) est scrapé sur tous les sites en un appel ; un échec
(rate-limit, timeout) est capturé dans `self.errors` et n'interrompt pas le run.
Indeed est le plus fiable ; LinkedIn/Glassdoor rate-limitent souvent — c'est
justement ce que ce run de validation doit révéler.
"""

from __future__ import annotations

import logging
import time
from typing import Any

import pandas as pd
from jobspy import scrape_jobs

from .base import RawOpportunity, Source

# JobSpy crée un logger par site (`JobSpy:<Site>`) avec propagate=False : il faut
# donc y attacher notre handler directement pour capturer ses erreurs.
_JOBSPY_LOGGERS = ("JobSpy:Indeed", "JobSpy:LinkedIn", "JobSpy:Glassdoor", "JobSpy:Google")


class _CollectHandler(logging.Handler):
    """Capture les WARNING/ERROR émis par JobSpy (rate-limit, API 400…) pour le rapport."""

    def __init__(self, sink: list[str]) -> None:
        super().__init__(level=logging.WARNING)
        self._sink = sink

    def emit(self, record: logging.LogRecord) -> None:
        site = record.name.split(":", 1)[-1]
        self._sink.append(f"{site} — {record.getMessage()}")


def _clean(v: Any) -> Any:
    if v is None:
        return None
    try:
        if pd.isna(v):
            return None
    except (TypeError, ValueError):
        pass
    return v


def _str(v: Any) -> str | None:
    v = _clean(v)
    if v is None:
        return None
    s = str(v).strip()
    return s or None


def _int(v: Any) -> int | None:
    v = _clean(v)
    if v is None:
        return None
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


def _bool(v: Any) -> bool:
    v = _clean(v)
    return bool(v) if v is not None else False


def _date(v: Any) -> str | None:
    v = _clean(v)
    if v is None:
        return None
    try:
        return str(v)[:10]  # préfixe ISO 'YYYY-MM-DD'
    except (TypeError, ValueError):
        return None


class JobSpySource(Source):
    name = "jobspy"

    def __init__(self, config: dict[str, Any]) -> None:
        super().__init__()
        self.sites: list[str] = config.get("sites", ["indeed", "google"])
        self.queries: list[dict[str, Any]] = config.get("queries", [])
        self.locations: list[dict[str, Any]] = config.get("locations", [])
        self.results_wanted: int = int(config.get("results_wanted", 15))
        self.hours_old: int | None = config.get("hours_old")
        self.linkedin_fetch_description: bool = bool(
            config.get("linkedin_fetch_description", False)
        )
        self.delay_seconds: float = float(config.get("delay_seconds", 2))

    def fetch(self) -> list[RawOpportunity]:
        results: list[RawOpportunity] = []
        combos = [(q, loc) for q in self.queries for loc in self.locations]
        total = len(combos)

        handler = _CollectHandler(self.errors)
        attached = [logging.getLogger(name) for name in _JOBSPY_LOGGERS]
        for lg in attached:
            lg.addHandler(handler)
        try:
            for i, (query, loc) in enumerate(combos, start=1):
                term = str(query["term"])
                location = str(loc["location"])
                label = f'"{term}" @ {location}'
                print(f"  [{i:>2}/{total}] {label} …", flush=True)
                try:
                    df = scrape_jobs(
                        site_name=self.sites,
                        search_term=term,
                        google_search_term=f"{term} jobs near {location}",
                        location=location,
                        job_type=query.get("job_type"),
                        results_wanted=self.results_wanted,
                        hours_old=self.hours_old,
                        country_indeed=loc.get("country_indeed", "worldwide"),
                        linkedin_fetch_description=self.linkedin_fetch_description,
                        description_format="markdown",
                        verbose=0,
                    )
                except Exception as exc:  # noqa: BLE001 — une combo qui plante ne bloque rien
                    self.errors.append(f"[{label}] {type(exc).__name__}: {exc}")
                    continue

                if df is None or df.empty:
                    continue

                kind = str(query.get("kind", "job"))
                for r in df.to_dict("records"):
                    url = _str(r.get("job_url")) or _str(r.get("job_url_direct"))
                    title = _str(r.get("title"))
                    if not title:
                        continue
                    results.append(
                        RawOpportunity(
                            title=title,
                            company=_str(r.get("company")) or "(inconnu)",
                            location=_str(r.get("location")) or location,
                            remote=_bool(r.get("is_remote")),
                            url=url or "",
                            description=_str(r.get("description")),
                            salary_min=_int(r.get("min_amount")),
                            salary_max=_int(r.get("max_amount")),
                            currency=_str(r.get("currency")),
                            source=_str(r.get("site")) or "unknown",
                            posted_at=_date(r.get("date_posted")),
                            kind=kind,
                        )
                    )

                if self.delay_seconds and i < total:
                    time.sleep(self.delay_seconds)
        finally:
            for lg in attached:
                lg.removeHandler(handler)

        return results
