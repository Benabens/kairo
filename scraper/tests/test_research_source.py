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
    fetch_page,
    load_registry,
    page_text,
)
from tests.fakes import FakeDb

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
    enabled: true
    tos_restricted: true
    groups:
      CERN Member States: [CH, FR, DE]
  - id: summer-epfl
    name: Summer@EPFL
    institution: epfl
    city: Lausanne
    url: https://summer.epfl.ch/
    domains: [cs]
    enabled: true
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


def test_le_scan_pose_les_lignes_au_catalogue_sans_le_texte_des_pages(tmp_path: Path) -> None:
    """Au scan, aucune requête : le résumé est écrit par Kairo, jamais repris de la page (les
    conditions de la plupart des sites interdisent d'en republier le contenu)."""
    reg = registry(tmp_path)
    offers = ResearchProgramsSource(reg).fetch()
    assert [o.url for o in offers] == ["https://careers.cern/summer", "https://summer.epfl.ch/"]
    cern = offers[0]
    assert (cern.kind, cern.source, cern.company, cern.location) == (
        KIND, SOURCE, "CERN", "Meyrin, Suisse",
    )  # fmt: skip
    assert cern.deadline is None  # lue par le modèle et le code, jamais ici
    assert cern.description.startswith("CERN Summer Student Programme — CERN, Meyrin, Suisse.")
    assert "Domaines : physique, informatique." in cern.description
    assert "Applications close" not in cern.description


def polite_routes() -> dict[str, httpx.Response]:
    return {
        "https://careers.cern/robots.txt": httpx.Response(200, text="User-agent: *\nAllow: /"),
        "https://careers.cern/summer": httpx.Response(200, text=PAGE),
        "https://summer.epfl.ch/robots.txt": httpx.Response(200, text="User-agent: *\nDisallow: /"),
    }


def test_sync_garde_le_texte_hors_du_catalogue_et_dit_ce_qui_n_est_pas_couvert(
    tmp_path: Path,
) -> None:
    reg = registry(tmp_path)
    db = FakeDb(
        {
            "opportunity": [
                {"id": "o-cern", "url": "https://careers.cern/summer", "kind": KIND,
                 "added_by": None, "requirements": None},
                {"id": "o-epfl", "url": "https://summer.epfl.ch/", "kind": KIND,
                 "added_by": None, "requirements": None},
            ]
        }
    )  # fmt: skip
    now = datetime(2026, 10, 26, 6, tzinfo=UTC)
    with polite(polite_routes())() as http:
        report = rp.sync_pages(db, reg, http, now=now, log=lambda *_: None)
    assert report.changed == 1 and "summer-epfl" in report.uncovered  # robots.txt l'interdit
    (page,) = db.store["research_page"]
    assert page["opportunity_id"] == "o-cern"
    assert "Applications close on 26 January 2027." in page["body"]
    assert "body" not in db.store["opportunity"][0]  # le catalogue ne reçoit rien
    # Relue sans changement : rien n'est réécrit ; la lecture l'attend une fois.
    with polite(polite_routes())() as http:
        again = rp.sync_pages(db, reg, http, now=now, log=lambda *_: None)
    assert (again.changed, again.same) == (0, 1)
    (pending,) = rp.fetch_pending(db)
    assert pending["id"] == "o-cern" and "26 January 2027" in pending["description"]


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
        "https://summer.epfl.ch/robots.txt": httpx.Response(200, text="User-agent: *\nAllow: /"),
        "https://summer.epfl.ch/": httpx.Response(200, text=PAGE),
        "https://summer.epfl.ch/apply.html": httpx.Response(200, text=faq),
    }
    with polite(routes)() as http:
        fetched = fetch_page(http, reg.programmes[1])
    assert "Applications close on 26 January 2027." in (fetched.text or "")
    assert "— Page : https://summer.epfl.ch/apply.html —" in (fetched.text or "")
    assert "only for students from other institutions" in (fetched.text or "")
    with pytest.raises(RegistryError, match="pages"):
        registry(
            tmp_path, REGISTRY.replace("[https://summer.epfl.ch/apply.html]", "[http://x.org]")
        )


def test_une_ligne_sans_enabled_reste_eteinte(tmp_path: Path) -> None:
    """Règle des sources : une ligne entre ÉTEINTE tant qu'elle ne dit pas `enabled: true`."""
    reg = registry(tmp_path, REGISTRY.replace("    enabled: true\n    tos_restricted: true\n", ""))
    assert [p.id for p in reg.programmes if p.enabled] == ["summer-epfl"]


def test_un_site_dont_les_cgu_interdisent_la_reprise_reste_au_proprietaire(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`tos_restricted` (CLAUDE.md, règle du 21/10) : lu une fois par jour, réservé au
    propriétaire tant que KAIRO_TOS_RESTRICTED_PUBLIC ne l'ouvre pas ; jamais rouvert ici."""
    reg = registry(tmp_path)
    rows = [
        {"id": "o-cern", "url": "https://careers.cern/summer", "kind": KIND, "added_by": None,
         "owner_only": False},
        {"id": "o-epfl", "url": "https://summer.epfl.ch/", "kind": KIND, "added_by": None,
         "owner_only": False},
    ]  # fmt: skip
    db = FakeDb({"opportunity": rows})
    monkeypatch.delenv("KAIRO_TOS_RESTRICTED_PUBLIC", raising=False)
    now = datetime(2026, 10, 26, 6, tzinfo=UTC)
    with polite(polite_routes())() as http:
        rp.sync_pages(db, reg, http, now=now, log=lambda *_: None)
    assert [r["owner_only"] for r in rows] == [True, False]
    # Ouvert par le réglage global : la synchronisation ne rouvre rien (acte explicite en base).
    monkeypatch.setenv("KAIRO_TOS_RESTRICTED_PUBLIC", "1")
    with polite(polite_routes())() as http:
        rp.sync_pages(db, reg, http, now=now, log=lambda *_: None)
    assert rows[0]["owner_only"] is True


def test_apres_une_lecture_l_eligibilite_se_recalcule_sans_ia() -> None:
    calls: list[list[str]] = []

    class Done:
        returncode = 0

    def run(cmd, **_kw):
        calls.append(cmd[1:])
        return Done()

    assert rp.rerank_after_read(run=run, log=lambda *_: None)
    assert calls == [["rerank.py", "--all", "--stale-facts", "--scheduled"]]
