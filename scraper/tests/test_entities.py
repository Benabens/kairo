"""Entités HTML des titres, entreprises et lieux : décodées une fois, à l'entrée du scan.

Cas réels relevés en prod le 11/12/2026 (LinkedIn par JobSpy) ; Greenhouse rend déjà « & »."""

from __future__ import annotations

import pytest

import ingest
from sources.base import RawOpportunity


def _offer(title: str, company: str = "Acme", location: str = "Paris") -> RawOpportunity:
    return RawOpportunity(
        title=title,
        company=company,
        location=location,
        remote=False,
        url="https://example.com/1",
        description=None,
        salary_min=None,
        salary_max=None,
        currency=None,
        source="linkedin",
        posted_at=None,
        kind="internship",
    )


@pytest.mark.parametrize(
    ("raw", "clean"),
    [
        # linkedin (JobSpy)
        ("Praktikum Security &amp; SOC/SIEM", "Praktikum Security & SOC/SIEM"),
        ("Stage - Ingénieur(e) Données - R&amp;D H/F", "Stage - Ingénieur(e) Données - R&D H/F"),
        (
            "Internship &#8211; Digital Marketing | On-Site Mumbai &#8211",
            "Internship – Digital Marketing | On-Site Mumbai –",
        ),
        # double encodage
        ("Cloud Security &amp;amp; AI", "Cloud Security & AI"),
        ("&lt;Platform&gt; &quot;Core&quot; &#39;Infra&#x27;", "<Platform> \"Core\" 'Infra'"),
        ("Data&nbsp;Engineer", "Data Engineer"),
        # déjà propre (Greenhouse) : intact
        ("Support Engineer, (Cloud Security & AI)", "Support Engineer, (Cloud Security & AI)"),
        ("AT&T Labs R&D", "AT&T Labs R&D"),
        # pas d'entité nommée sans point-virgule : « &notice » n'est pas « ¬ice »
        ("Q&notice desk", "Q&notice desk"),
    ],
)
def test_title_entities_are_decoded(raw: str, clean: str) -> None:
    assert _offer(raw).title == clean


def test_company_and_location_are_decoded() -> None:
    o = _offer("Intern", company="Procter &amp; Gamble", location="Z&#252;rich")
    assert (o.company, o.location) == ("Procter & Gamble", "Zürich")


def test_ingest_payload_decodes_an_old_csv_row() -> None:
    row = {"title": "Stage IA &amp; Data", "company": "Ben &amp; Co", "source": "linkedin"}
    p = ingest.to_payload(row)
    assert (p["title"], p["company"]) == ("Stage IA & Data", "Ben & Co")
    # L'empreinte est celle du texte décodé : la même que le scan d'aujourd'hui calcule.
    clean = ingest.to_payload({**row, "title": "Stage IA & Data", "company": "Ben & Co"})
    assert p["dedupe_hash"] == clean["dedupe_hash"]
