"""Ce que chaque board a LISTÉ au scan (`ATSBoardsSource.listings`) — la base de la règle
« une annonce absente de la liste du board au scan suivant est expirée » (offers_health.py).

La liste est celle de la plateforme, AVANT le filtre de titres : une annonce qu'on n'a pas
gardée reste une annonce ouverte. Un board en panne ne dit rien (absent de `listings`).
Greenhouse, Lever, Ashby rendent leur liste entière : elle est « complète ». Un connecteur
(Workday, Eightfold…) peut ne lire qu'une recherche ou s'arrêter à N pages : sa liste n'est
pas tenue pour complète, l'absence d'une annonce y est vérifiée une par une.
"""

from __future__ import annotations

import httpx

from sources.ats import ATSBoardsSource
from sources.boards.core import BoardTarget
from tests.boards_fixtures import load_json, replay

ACME = BoardTarget("greenhouse", "Acme", "acme")
CONFIG = {"ats": {"include_title_terms": ["intern"]}}


def greenhouse(request: httpx.Request) -> httpx.Response | None:
    if request.url.host != "boards-api.greenhouse.io":
        return None
    if request.url.path == "/v1/boards/acme/jobs":
        return httpx.Response(200, json={"jobs": [
            {"id": 1, "title": "Machine Learning Intern",
             "absolute_url": "https://job-boards.greenhouse.io/acme/jobs/1"},
            {"id": 2, "title": "Finance Director",
             "absolute_url": "https://job-boards.greenhouse.io/acme/jobs/2"},
        ]})
    return httpx.Response(500)


def test_la_liste_entiere_du_board_meme_les_titres_non_gardes():
    http, _ = replay(greenhouse)
    source = ATSBoardsSource(CONFIG, targets=[ACME], http=http)
    assert [o.title for o in source.fetch()] == ["Machine Learning Intern"]
    listing = source.listings["ats:greenhouse:acme"]
    assert listing.complete is True
    assert listing.urls == (
        "https://job-boards.greenhouse.io/acme/jobs/1",
        "https://job-boards.greenhouse.io/acme/jobs/2",
    )


def test_un_board_en_panne_ne_dit_rien():
    broken = BoardTarget("greenhouse", "Broken", "broken")
    http, _ = replay(greenhouse)
    source = ATSBoardsSource(CONFIG, targets=[broken, ACME], http=http)
    source.fetch()
    assert set(source.listings) == {"ats:greenhouse:acme"}


def test_un_connecteur_donne_sa_liste_sans_la_dire_complete():
    jane = BoardTarget(provider="janestreet", name="Jane Street", slug="open-roles")

    def site(request: httpx.Request) -> httpx.Response | None:
        if request.url.host == "www.janestreet.com" and request.url.path == "/jobs/main.json":
            return httpx.Response(200, json=load_json("janestreet/main.json"))
        return None

    http, _ = replay(site)
    source = ATSBoardsSource(CONFIG, targets=[jane], http=http)
    source.fetch()
    listing = source.listings["ats:janestreet:open-roles"]
    assert listing.complete is False
    assert len(listing.urls) == len(set(listing.urls)) == 9  # l'extrait enregistré
