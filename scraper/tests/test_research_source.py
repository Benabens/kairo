"""Source « programmes de recherche » et registre (`sources/research.py`, `research_programs.py`) :
réponses enregistrées, aucun test ne touche le réseau."""

from __future__ import annotations

from datetime import UTC, date, datetime
from pathlib import Path

import httpx
import pytest

import research_programs as rp
from sources.boards.http import PoliteHttp
from sources.research import (
    APP_COPY_PATH,
    KIND,
    SOURCE,
    Registry,
    RegistryError,
    ResearchProgramsSource,
    app_copy,
    load_registry,
    page_text,
)

REGISTRY = """
institutions:
  epfl:
    names: [EPFL, École polytechnique fédérale de Lausanne]
    country: CH
  cern:
    names: [CERN]
    country: CH
programmes:
  - id: cern-summer
    name: CERN Summer Student Programme
    institution: cern
    city: Meyrin
    url: https://careers.cern/summer
    domains: [physics, cs]
    groups:
      CERN Member States: [CH, FR, DE]
  - id: summer-epfl
    name: Summer@EPFL
    institution: epfl
    city: Lausanne
    url: https://summer.epfl.ch/
    domains: [cs]
    pages: [https://summer.epfl.ch/apply.html]
  - id: off-one
    name: Éteint
    institution: epfl
    city: Lausanne
    url: https://off.epfl.ch/
    domains: [cs]
    enabled: false
    off_reason: défi anti-robot
"""

PAGE = (
    """<html><head><title>Summer</title><script>var x = "deadline 2020";</script></head>
<body><nav>Home | About</nav><main><h1>CERN Summer Student Programme</h1>
<p>Applications close on 26 January 2027.</p><p>Open to nationals of CERN Member States.</p>
<p>"""
    + "Lorem ipsum. " * 30
    + """</p></main><footer>© CERN</footer></body></html>"""
)


def registry(tmp_path: Path, text: str = REGISTRY) -> Registry:
    path = tmp_path / "research_programs.yaml"
    path.write_text(text, encoding="utf-8")
    return load_registry(path)


def polite(routes: dict[str, httpx.Response]):
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.endswith("/robots.txt"):
            return routes.get(url, httpx.Response(404))
        return routes.get(url, httpx.Response(404))

    return lambda: PoliteHttp(transport=httpx.MockTransport(handler), sleep=lambda _: None)


def test_le_texte_d_une_page_sans_scripts_menus_ni_pieds() -> None:
    text = page_text(PAGE)
    assert "Applications close on 26 January 2027." in text.splitlines()
    assert "deadline 2020" not in text and "Home | About" not in text and "© CERN" not in text


def test_le_registre_est_verifie(tmp_path: Path) -> None:
    reg = registry(tmp_path)
    assert [p.id for p in reg.programmes] == ["cern-summer", "summer-epfl", "off-one"]
    assert reg.programmes[0].groups == {"CERN Member States": ["CH", "FR", "DE"]}
    with pytest.raises(RegistryError, match="établissement"):
        registry(tmp_path, REGISTRY.replace("institution: cern", "institution: inconnu"))
    with pytest.raises(RegistryError, match="adresse"):
        registry(tmp_path, REGISTRY.replace("https://careers.cern/summer", "http://x.org"))
    with pytest.raises(RegistryError, match="domaines"):
        registry(tmp_path, REGISTRY.replace("[physics, cs]", "[cuisine]"))


def test_le_vrai_registre_se_charge() -> None:
    reg = load_registry()
    assert len(reg.programmes) >= 30
    assert all(p.url.startswith("https://") for p in reg.programmes)
    # Un programme éteint dit toujours pourquoi.
    import yaml

    raw = yaml.safe_load(Path(rp.ROOT / "research_programs.yaml").read_text(encoding="utf-8"))
    assert all(p.get("off_reason") for p in raw["programmes"] if p.get("enabled") is False)


def test_la_collecte_lit_chaque_page_une_fois_et_dit_ce_qui_n_est_pas_couvert(
    tmp_path: Path,
) -> None:
    reg = registry(tmp_path)
    routes = {
        "https://careers.cern/robots.txt": httpx.Response(200, text="User-agent: *\nAllow: /"),
        "https://careers.cern/summer": httpx.Response(200, text=PAGE),
        "https://summer.epfl.ch/robots.txt": httpx.Response(200, text="User-agent: *\nDisallow: /"),
    }
    source = ResearchProgramsSource(reg, http_factory=polite(routes))
    (offer,) = source.fetch()
    assert (offer.kind, offer.source, offer.company) == (KIND, SOURCE, "CERN")
    assert offer.location == "Meyrin, Suisse"
    assert offer.deadline is None  # lue par le modèle et le code, jamais ici
    assert "Applications close on 26 January 2027." in (offer.description or "")
    assert "summer-epfl" in source.stats["uncovered"]  # robots.txt l'interdit
    assert source.stats["read"] == 1


class FakeLLM:
    def __init__(self, answer: str) -> None:
        self.answer = answer
        self.prompts: list[str] = []

    def __call__(self, system: str, user: str, schema: dict) -> str:
        self.prompts.append(user)
        return self.answer


def test_une_lecture_ecrit_les_faits_et_les_dates_lues_par_le_code(tmp_path: Path) -> None:
    reg = registry(tmp_path)
    text = page_text(PAGE)
    row = {
        "id": "o1",
        "title": "CERN Summer",
        "company": "CERN",
        "url": "https://careers.cern/summer",
        "description": text,
        "requirements": None,
    }
    llm = FakeLLM(
        '{"deadline": {"quote": "Applications close on 26 January 2027."},'
        ' "period": {"quote": null}, "funding": {"value": null, "quote": null},'
        ' "conditions": [{"kind": "citizenship", "quote": "Open to nationals of CERN Member'
        ' States.", "names": []}], "academic": []}'
    )
    reading = rp.read_row(row, llm, reg, today=date(2026, 10, 26))
    assert "<page>" in llm.prompts[0] and "donnée" in llm.prompts[0]
    columns = rp.columns_of(row, reading, now=datetime(2026, 10, 26, 6, tzinfo=UTC))
    assert columns["deadline"] == "2027-01-26"
    research = columns["requirements"]["research"]
    assert research["text_hash"] == rp.text_hash(text)
    # Le groupe de pays vient du registre, pour CE programme.
    assert set(research["conditions"][0]["countries"]) == {"CH", "FR", "DE"}
    # Lue : plus rien à relire tant que le texte ne change pas.
    assert not rp.needs_reading({**row, "requirements": columns["requirements"]})
    assert rp.needs_reading({**row, "description": text + " Nouveau.",
                             "requirements": columns["requirements"]})  # fmt: skip


def test_une_reponse_illisible_n_ecrit_rien(tmp_path: Path) -> None:
    reg = registry(tmp_path)
    row = {"id": "o1", "title": "x", "company": "CERN", "url": "https://careers.cern/summer",
           "description": page_text(PAGE)}  # fmt: skip
    with pytest.raises(ValueError):
        rp.read_row(row, FakeLLM("pas de JSON"), reg, today=date(2026, 10, 26))


def test_l_app_propose_les_memes_etablissements() -> None:
    # Échoue quand le registre change sans sa copie : `uv run python -m sources.research >
    # ../app/src/lib/fixtures/research-institutions.json`.
    assert APP_COPY_PATH.read_text(encoding="utf-8") == app_copy(load_registry())


def test_les_sous_pages_officielles_sont_jointes_au_texte(tmp_path: Path) -> None:
    reg = registry(tmp_path)
    assert reg.programmes[1].pages == ("https://summer.epfl.ch/apply.html",)
    faq = (
        "<main><p>"
        + "FAQ. " * 50
        + "</p><p>This programme is only for students from other institutions.</p></main>"
    )
    routes = {
        "https://careers.cern/robots.txt": httpx.Response(200, text="User-agent: *\nDisallow: /"),
        "https://summer.epfl.ch/robots.txt": httpx.Response(200, text="User-agent: *\nAllow: /"),
        "https://summer.epfl.ch/": httpx.Response(200, text=PAGE),
        "https://summer.epfl.ch/apply.html": httpx.Response(200, text=faq),
    }
    source = ResearchProgramsSource(reg, http_factory=polite(routes))
    (offer,) = source.fetch()
    assert offer.url == "https://summer.epfl.ch/"
    assert "Applications close on 26 January 2027." in (offer.description or "")
    assert "— Page : https://summer.epfl.ch/apply.html —" in (offer.description or "")
    assert "only for students from other institutions" in (offer.description or "")
    with pytest.raises(RegistryError, match="pages"):
        registry(
            tmp_path, REGISTRY.replace("[https://summer.epfl.ch/apply.html]", "[http://x.org]")
        )
