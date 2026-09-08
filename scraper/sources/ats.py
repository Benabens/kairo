"""Connecteurs directs vers les job boards publics des principaux ATS.

Cette source ne scrape pas les interfaces LinkedIn/Indeed. Elle interroge les
endpoints publics exposés par Greenhouse, Lever, Ashby et SmartRecruiters pour
les entreprises déclarées dans ``config.yaml``. Le filtrage des titres se fait
avant le scoring afin de garder le volume et le coût LLM sous contrôle.
"""

from __future__ import annotations

import html
import re
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import httpx

from .base import RawOpportunity, Source

_RETRYABLE_STATUS = frozenset({429, 500, 502, 503, 504})
_BLOCK_TAG_RE = re.compile(r"(?i)</?(?:br|p|div|li|ul|ol|h[1-6])\b[^>]*>")
_TAG_RE = re.compile(r"<[^>]+>")
_SPACE_RE = re.compile(r"\s+")
_INTERN_RE = re.compile(
    r"(?i)(?:\bintern(?:ship)?\b|\bstagiaire\b|\bworking student\b|"
    r"\bco[ -]?op\b|\bapprenti(?:ce|ceship)?\b)"
)


@dataclass(frozen=True, slots=True)
class BoardTarget:
    """Une entreprise et son identifiant public chez un fournisseur ATS."""

    provider: str
    name: str
    slug: str
    region: str = "global"


def _plain_text(value: Any) -> str:
    """HTML ou texte brut -> texte compact, stable pour le CSV et le LLM."""
    raw = str(value or "")
    raw = _BLOCK_TAG_RE.sub("\n", raw)
    raw = _TAG_RE.sub(" ", raw)
    return _SPACE_RE.sub(" ", html.unescape(raw)).strip()


def _iso_date(value: Any) -> str | None:
    raw = str(value or "").strip()
    if not raw:
        return None
    if raw.isdigit():
        try:
            return datetime.fromtimestamp(int(raw) / 1000, tz=UTC).date().isoformat()
        except (OverflowError, OSError, ValueError):
            return None
    match = re.match(r"\d{4}-\d{2}-\d{2}", raw)
    return match.group(0) if match else None


def _amount(value: Any) -> int | None:
    try:
        return int(float(value)) if value is not None else None
    except (TypeError, ValueError):
        return None


def _normalized(value: str) -> str:
    return _SPACE_RE.sub(" ", re.sub(r"[^\w]+", " ", value.casefold())).strip()


def _location_name(value: Any) -> str:
    if isinstance(value, dict):
        return str(value.get("fullLocation") or value.get("name") or "").strip()
    if isinstance(value, list):
        return ", ".join(str(part).strip() for part in value if str(part).strip())
    return str(value or "").strip()


class ATSBoardsSource(Source):
    """Agrège les boards ATS configurés, sans faire échouer le run global."""

    name = "ats"

    def __init__(self, config: dict[str, Any]) -> None:
        super().__init__()
        ats = config.get("ats") or {}
        self.enabled = bool(ats.get("enabled", True))
        self.timeout_seconds = float(ats.get("timeout_seconds", 20))
        self.retries = max(0, int(ats.get("retries", 2)))
        self.max_results_per_board = max(1, int(ats.get("max_results_per_board", 250)))
        self.title_terms = tuple(
            term for term in (_normalized(str(v)) for v in ats.get("include_title_terms", []))
            if term
        )
        self.targets = [
            BoardTarget(
                provider=str(row.get("provider", "")).strip().lower(),
                name=str(row.get("name", "")).strip(),
                slug=str(row.get("slug", "")).strip(),
                region=str(row.get("region", "global")).strip().lower(),
            )
            for row in ats.get("boards", [])
            if row.get("enabled", True) and row.get("provider") and row.get("slug")
        ]

    def fetch(self) -> list[RawOpportunity]:
        if not self.enabled or not self.targets:
            return []

        out: list[RawOpportunity] = []
        headers = {
            "Accept": "application/json",
            "User-Agent": "KairoOpportunityCrawler/0.1 (+https://github.com/Benabens/kairo)",
        }
        with httpx.Client(
            headers=headers,
            timeout=self.timeout_seconds,
            follow_redirects=True,
        ) as client:
            for target in self.targets:
                try:
                    handler = getattr(self, f"_fetch_{target.provider}", None)
                    if handler is None:
                        raise ValueError(f"fournisseur inconnu: {target.provider}")
                    items = handler(client, target)
                    out.extend(items[: self.max_results_per_board])
                except Exception as exc:  # noqa: BLE001 - une entreprise ne bloque jamais les autres
                    self.errors.append(
                        f"ats:{target.provider}:{target.slug} — {type(exc).__name__}: {exc}"
                    )
        return out

    def _matches(self, title: str) -> bool:
        if not self.title_terms:
            return True
        normalized = f" {_normalized(title)} "
        return any(f" {term} " in normalized for term in self.title_terms)

    @staticmethod
    def _kind(title: str, employment_type: str = "") -> str:
        return "internship" if _INTERN_RE.search(f"{title} {employment_type}") else "job"

    @staticmethod
    def _remote(location: str, workplace_type: str = "") -> bool:
        text = f"{location} {workplace_type}".casefold()
        return "remote" in text or "télétravail" in text

    def _json(
        self,
        client: httpx.Client,
        url: str,
        params: dict[str, Any] | None = None,
    ) -> Any:
        last_error: Exception | None = None
        for attempt in range(self.retries + 1):
            try:
                response = client.get(url, params=params)
                if response.status_code in _RETRYABLE_STATUS and attempt < self.retries:
                    time.sleep(0.5 * (2**attempt))
                    continue
                response.raise_for_status()
                return response.json()
            except (httpx.HTTPError, ValueError) as exc:
                last_error = exc
                if attempt < self.retries:
                    time.sleep(0.5 * (2**attempt))
        raise RuntimeError(str(last_error or "réponse API illisible"))

    def _fetch_greenhouse(
        self, client: httpx.Client, target: BoardTarget
    ) -> list[RawOpportunity]:
        data = self._json(
            client,
            f"https://boards-api.greenhouse.io/v1/boards/{target.slug}/jobs",
            {"content": "true"},
        )
        items: list[RawOpportunity] = []
        for job in data.get("jobs", []):
            title = str(job.get("title") or "").strip()
            if not title or not self._matches(title):
                continue
            location = _location_name(job.get("location")) or "Non précisé"
            items.append(
                RawOpportunity(
                    title=title,
                    company=target.name or target.slug,
                    location=location,
                    remote=self._remote(location),
                    url=str(job.get("absolute_url") or "").strip(),
                    description=_plain_text(job.get("content")) or None,
                    salary_min=None,
                    salary_max=None,
                    currency=None,
                    source=f"ats:greenhouse:{target.slug}",
                    posted_at=None,
                    kind=self._kind(title),
                )
            )
        return items

    def _fetch_lever(self, client: httpx.Client, target: BoardTarget) -> list[RawOpportunity]:
        host = "api.eu.lever.co" if target.region == "eu" else "api.lever.co"
        data = self._json(client, f"https://{host}/v0/postings/{target.slug}", {"mode": "json"})
        items: list[RawOpportunity] = []
        for job in data:
            title = str(job.get("text") or "").strip()
            if not title or not self._matches(title):
                continue
            categories = job.get("categories") or {}
            all_locations = job.get("allLocations") or []
            location = _location_name(all_locations) or _location_name(categories.get("location"))
            location = location or "Non précisé"
            workplace_type = str(job.get("workplaceType") or "")
            salary = job.get("salaryRange") or {}
            description = job.get("descriptionPlain") or job.get("description")
            items.append(
                RawOpportunity(
                    title=title,
                    company=target.name or target.slug,
                    location=location,
                    remote=self._remote(location, workplace_type),
                    url=str(job.get("hostedUrl") or job.get("applyUrl") or "").strip(),
                    description=_plain_text(description) or None,
                    salary_min=_amount(salary.get("min")),
                    salary_max=_amount(salary.get("max")),
                    currency=str(salary.get("currency") or "").strip() or None,
                    source=f"ats:lever:{target.slug}",
                    posted_at=_iso_date(job.get("createdAt")),
                    kind=self._kind(title, str(categories.get("commitment") or "")),
                )
            )
        return items

    def _fetch_ashby(self, client: httpx.Client, target: BoardTarget) -> list[RawOpportunity]:
        data = self._json(client, f"https://api.ashbyhq.com/posting-api/job-board/{target.slug}")
        items: list[RawOpportunity] = []
        for job in data.get("jobs", []):
            title = str(job.get("title") or "").strip()
            if not title or not job.get("isListed", True) or not self._matches(title):
                continue
            location = _location_name(job.get("location")) or "Non précisé"
            workplace_type = str(job.get("workplaceType") or "")
            employment_type = str(job.get("employmentType") or "")
            items.append(
                RawOpportunity(
                    title=title,
                    company=target.name or target.slug,
                    location=location,
                    remote=self._remote(location, workplace_type),
                    url=str(job.get("jobUrl") or job.get("applyUrl") or "").strip(),
                    description=_plain_text(job.get("descriptionPlain")) or None,
                    salary_min=None,
                    salary_max=None,
                    currency=None,
                    source=f"ats:ashby:{target.slug}",
                    posted_at=_iso_date(job.get("publishedAt")),
                    kind=self._kind(title, employment_type),
                )
            )
        return items

    def _fetch_smartrecruiters(
        self, client: httpx.Client, target: BoardTarget
    ) -> list[RawOpportunity]:
        base = f"https://api.smartrecruiters.com/v1/companies/{target.slug}/postings"
        summaries: list[dict[str, Any]] = []
        offset = 0
        limit = 100
        while True:
            data = self._json(client, base, {"limit": limit, "offset": offset})
            batch = data.get("content", [])
            summaries.extend(job for job in batch if self._matches(str(job.get("name") or "")))
            offset += len(batch)
            if not batch or offset >= int(data.get("totalFound") or 0):
                break

        items: list[RawOpportunity] = []
        for summary in summaries[: self.max_results_per_board]:
            job_id = str(summary.get("id") or "").strip()
            if not job_id:
                continue
            try:
                job = self._json(client, f"{base}/{job_id}")
            except Exception as exc:  # noqa: BLE001 - un détail cassé ne bloque pas le board
                self.errors.append(
                    f"ats:smartrecruiters:{target.slug}:{job_id} — "
                    f"{type(exc).__name__}: {exc}"
                )
                continue
            title = str(job.get("name") or summary.get("name") or "").strip()
            location_data = job.get("location") or summary.get("location") or {}
            location = _location_name(location_data) or "Non précisé"
            sections = ((job.get("jobAd") or {}).get("sections") or {}).values()
            description = "\n".join(
                _plain_text(section.get("text"))
                for section in sections
                if isinstance(section, dict) and section.get("text")
            )
            employment = (job.get("typeOfEmployment") or {}).get("label") or ""
            remote = bool(location_data.get("remote")) or self._remote(location)
            items.append(
                RawOpportunity(
                    title=title,
                    company=target.name or (job.get("company") or {}).get("name") or target.slug,
                    location=location,
                    remote=remote,
                    url=str(job.get("postingUrl") or job.get("applyUrl") or "").strip(),
                    description=description or None,
                    salary_min=None,
                    salary_max=None,
                    currency=None,
                    source=f"ats:smartrecruiters:{target.slug}",
                    posted_at=_iso_date(job.get("releasedDate") or summary.get("releasedDate")),
                    kind=self._kind(title, str(employment)),
                )
            )
        return items
