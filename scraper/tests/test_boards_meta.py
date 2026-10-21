"""Connecteur Meta (metacareers.com), contre son sitemap et trois pages d'annonce enregistrés le
21/10/2026 (pages réduites à leur bloc JSON-LD `JobPosting`).

Règle de Ben du 21/10 (`tos_restricted`) : ses conditions interdisent la collecte automatisée ;
pages publiques, sans connexion, chemins autorisés par son robots.txt (`/profile/job_details/`,
sitemap déclaré), aucun défi servi. Le sitemap ne donne que des numéros : chaque annonce se lit
pour savoir ce qu'elle est, et la mémoire des annonces écartées (171) évite de la relire.
"""

from __future__ import annotations

import unittest

import httpx

from sources.boards import meta, posting_id_of
from sources.boards.core import BoardTarget, Stub, collect, is_student
from tests.boards_fixtures import load, replay

META = BoardTarget(
    provider="meta", name="Meta", slug="www.metacareers.com", tos_restricted=True,
    owner_only=True, params={"needs_memory": True, "students_only": True, "max_reads": 300},
)
INTERN = "1952991802037374"
PHD_INTERN = "2180490782513668"
ENGINEER = "998357492128826"


def site(request: httpx.Request) -> httpx.Response | None:
    if request.url.host != "www.metacareers.com":
        return None
    if request.url.path == "/jobsearch/sitemap.xml":
        return httpx.Response(200, text=load("meta/jobsearch_sitemap.xml"),
                              headers={"content-type": "text/xml; charset=UTF-8"})
    for posting in (INTERN, PHD_INTERN, ENGINEER):
        if request.url.path == f"/profile/job_details/{posting}/":
            return httpx.Response(200, text=load(f"meta/job_{posting}.html"),
                                  headers={"content-type": "text/html"})
    return None


class ListingTests(unittest.TestCase):
    def test_le_sitemap_donne_les_numeros_sans_titre(self) -> None:
        http, seen = replay(site)
        stubs = meta.listing(http, META)
        self.assertEqual({s.id for s in stubs}, {INTERN, PHD_INTERN, ENGINEER})
        self.assertTrue(all(s.title == "" for s in stubs))
        self.assertEqual(len(seen), 1)


class DetailTests(unittest.TestCase):
    def read(self, posting: str):
        http, _ = replay(site)
        stub = next(s for s in meta.listing(http, META) if s.id == posting)
        return meta.detail(http, META, stub)

    def test_un_stage_avec_son_texte_ses_lieux_et_sa_date(self) -> None:
        offer = self.read(INTERN)
        self.assertEqual(offer.title, "Software Engineering Intern")
        self.assertEqual(offer.kind, "internship")
        self.assertEqual(offer.location, "Bellevue, WA")
        self.assertIn("Menlo Park, CA", offer.description)  # les autres lieux, en note
        self.assertGreater(len(offer.description), 500)
        self.assertNotIn("&nbsp;", offer.description)
        self.assertRegex(offer.posted_at or "", r"^\d{4}-\d{2}-\d{2}$")
        self.assertEqual(offer.source, "ats:meta:www.metacareers.com")

    def test_un_poste_confirme_reste_un_poste(self) -> None:
        offer = self.read(ENGINEER)
        self.assertEqual((offer.title, offer.kind), ("Software Engineer, Machine Learning", "job"))

    def test_une_page_sans_donnees_est_une_erreur_pas_une_annonce_vide(self) -> None:
        http, _ = replay(lambda r: httpx.Response(200, text="<html><title>Meta</title></html>")
                         if r.url.host == "www.metacareers.com" else None)
        stub = Stub(id="1", title="", location="",
                    url="https://www.metacareers.com/profile/job_details/1/")
        with self.assertRaises(ValueError):
            meta.detail(http, META, stub)


class CollectTests(unittest.TestCase):
    def test_seules_les_annonces_etudiantes_entrent_les_autres_sont_retenues(self) -> None:
        http, _ = replay(site)
        dropped: list[str] = []
        kept = collect(meta, http, META, wanted=is_student, errors=[], dropped=dropped)
        self.assertEqual(
            sorted(o.title for o in kept),
            ["Software Engineer Intern, Machine Learning (PhD)", "Software Engineering Intern"],
        )
        self.assertEqual(dropped, [f"https://www.metacareers.com/profile/job_details/{ENGINEER}/"])


class AddressTests(unittest.TestCase):
    def test_identifiant_et_site(self) -> None:
        url = f"https://www.metacareers.com/profile/job_details/{INTERN}/"
        self.assertEqual(meta.posting_id(url), INTERN)
        self.assertEqual(posting_id_of(url, "meta"), INTERN)
        self.assertIsNone(meta.posting_id("https://www.metacareers.com/jobs/"))
        self.assertEqual(meta.detect("https://www.metacareers.com/jobsearch/", ""),
                         {"slug": "www.metacareers.com", "params": {}})


if __name__ == "__main__":
    unittest.main()
