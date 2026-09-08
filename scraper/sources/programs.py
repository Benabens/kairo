"""Source « programmes » : pages officielles surveillées — crédits API, cloud,
programmes étudiants et fellowships (SPEC.md §5, catégorie watcher).

Liste curatée : chaque entrée est vérifiée joignable à chaque run (un
programme retiré/déplacé sort du flux et remonte dans `errors`). L'extraction
de contenu (diff + LLM) viendra en V2 ; ici on garantit la présence de ces
opportunités permanentes dans l'espace Programmes.
"""

from __future__ import annotations

import httpx

from .base import RawOpportunity, Source

_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)

# kind : 'api_credits' (crédits API/cloud) ou 'program' (programme/fellowship).
WATCHED: list[dict] = [
    {
        "title": "GitHub Student Developer Pack",
        "company": "GitHub",
        "url": "https://education.github.com/pack",
        "kind": "api_credits",
        "description": "Pack étudiant : dizaines d'outils et crédits cloud gratuits "
                       "(Copilot, DigitalOcean, Heroku…) avec une adresse étudiante.",
    },
    {
        "title": "AWS Activate",
        "company": "Amazon Web Services",
        "url": "https://aws.amazon.com/activate/",
        "kind": "api_credits",
        "description": "Crédits AWS (jusqu'à 100 k$) pour startups et projets early-stage.",
    },
    {
        "title": "Google for Startups Cloud Program",
        "company": "Google",
        "url": "https://cloud.google.com/startup",
        "kind": "api_credits",
        "description": "Crédits Google Cloud (jusqu'à 200 k$ sur 2 ans) pour startups.",
    },
    {
        "title": "Microsoft for Startups",
        "company": "Microsoft",
        "url": "https://www.microsoft.com/en-us/startups",
        "kind": "api_credits",
        "description": "Crédits Azure et outils (jusqu'à 150 k$) pour startups.",
    },
    {
        "title": "NVIDIA Inception",
        "company": "NVIDIA",
        "url": "https://www.nvidia.com/en-us/startups/",
        "kind": "program",
        "description": "Programme startups IA : hardware à prix réduit, crédits cloud, "
                       "mise en réseau investisseurs.",
    },
    {
        "title": "Google Summer of Code",
        "company": "Google",
        "url": "https://summerofcode.withgoogle.com/",
        "kind": "program",
        "description": "Programme open source rémunéré (12+ semaines) — candidatures "
                       "au printemps, idéal profil étudiant.",
    },
    {
        "title": "MLH Fellowship",
        "company": "MLH",
        "url": "https://fellowship.mlh.io/",
        "kind": "program",
        "description": "Fellowship remote de 12 semaines (open source / SWE), "
                       "alternative crédible à un stage classique.",
    },
    {
        "title": "ELLIS PhD & Postdoc Program",
        "company": "ELLIS",
        "url": "https://ellis.eu/phd-postdoc",
        "kind": "program",
        "description": "Réseau d'excellence européen en ML : doctorats co-encadrés "
                       "entre labos top-tier.",
    },
    {
        "title": "Anthropic for Startups",
        "company": "Anthropic",
        "url": "https://www.anthropic.com/startups",
        "kind": "api_credits",
        "description": "Crédits API Claude et accompagnement pour startups.",
    },
    # (OpenAI Researcher Access Program retiré : openai.com répond 403 aux
    # requêtes automatisées — un watcher qui échoue à chaque run n'apporte rien.)
]


class ProgramsSource(Source):
    name = "programs"

    def fetch(self) -> list[RawOpportunity]:
        out: list[RawOpportunity] = []
        with httpx.Client(
            headers={"User-Agent": _UA}, timeout=12, follow_redirects=True
        ) as client:
            for entry in WATCHED:
                try:
                    resp = client.get(entry["url"])
                    if resp.status_code >= 400:
                        raise RuntimeError(f"HTTP {resp.status_code}")
                except Exception as exc:  # noqa: BLE001 — page morte = signalée, pas fatale
                    self.errors.append(f"programs — {entry['title']}: {exc}")
                    continue
                out.append(
                    RawOpportunity(
                        title=entry["title"],
                        company=entry["company"],
                        location="Online",
                        remote=True,
                        url=entry["url"],
                        description=entry["description"],
                        salary_min=None,
                        salary_max=None,
                        currency=None,
                        source="custom:watcher",
                        posted_at=None,
                        kind=entry["kind"],
                        deadline=None,
                        starts_at=None,  # pages permanentes : aucune date, rien d'inventé
                        ends_at=None,
                    )
                )
        return out
