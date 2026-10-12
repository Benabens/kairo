"""Connecteur Jibe (sites carrière iCIMS), contre les réponses enregistrées de Susquehanna."""

from __future__ import annotations

import unittest

import httpx

from sources.boards import jibe
from sources.boards.core import BoardTarget, collect
from tests.boards_fixtures import load_json, replay

SIG = BoardTarget(
    provider="jibe",
    name="Susquehanna International Group",
    slug="careers.sig.com",
    params={"host": "careers.sig.com"},
)
BY_CATEGORY = {
    "Interns + Co-ops": "interns",
    "New Graduates": "grads",
    "Student Discovery Program": "discovery",
}


def sig(request: httpx.Request) -> httpx.Response | None:
    """careers.sig.com tel qu'il répondait le 12/10/2026 (10 annonces par page enregistrée)."""
    if request.url.host != "careers.sig.com" or request.url.path != "/api/jobs":
        return None
    category = request.url.params.get("categories")
    if category is None:
        return httpx.Response(200, json=load_json("jibe/sig_jobs_all_page1.json"))
    page = load_json(f"jibe/sig_jobs_{BY_CATEGORY[category]}.json")
    if request.url.params.get("page") != "1":
        page = {**page, "jobs": []}
    return httpx.Response(200, json=page)


class JibeTests(unittest.TestCase):
    def test_les_categories_etudiantes_du_site_font_le_tri(self) -> None:
        """« Interns + Co-ops », « New Graduates », « Student Discovery Program » : pas les
        167 postes « Experienced Professionals »."""
        http, seen = replay(sig)
        stubs = jibe.listing(http, SIG)

        self.assertEqual(len(stubs), 9)  # 3 annonces enregistrées par catégorie
        self.assertTrue(all(stub.student for stub in stubs))
        asked = [r.url.params.get("categories") for r in seen]
        self.assertEqual(asked[0], None)  # une page pour connaître les catégories du site
        self.assertEqual(set(asked[1:]), set(BY_CATEGORY))
        self.assertNotIn("Experienced Professionals", asked)

    def test_annonce_complete_sans_autre_requete(self) -> None:
        http, seen = replay(sig)
        stub = next(s for s in jibe.listing(http, SIG) if s.id == "11620")
        before = len(seen)
        offer = jibe.detail(http, SIG, stub)

        self.assertEqual(offer.title, "Machine Learning Engineering Internship: Summer 2027")
        self.assertEqual(offer.company, "Susquehanna International Group")
        self.assertEqual(offer.location, "Hong Kong, Hong Kong")
        self.assertEqual(offer.posted_at, "2026-10-08")
        self.assertEqual(offer.kind, "internship")
        self.assertEqual(offer.url, "https://careers.sig.com/jobs/11620")
        self.assertEqual(offer.source, "ats:jibe:careers.sig.com")
        self.assertGreater(len(offer.description), 2000)
        self.assertNotIn("<p", offer.description)
        self.assertEqual(len(seen), before)  # le texte est déjà dans la liste

    def test_un_programme_decouverte_et_un_premier_poste(self) -> None:
        http, _ = replay(sig)
        collected = collect(jibe, http, SIG, wanted=lambda _title: False, errors=[])
        offers = {offer.title: offer for offer in collected}

        self.assertEqual(offers["Discovery Program: Capital Markets (On-site)"].kind, "program")
        self.assertEqual(offers["Trading Operations Analyst Graduate: 2027"].kind, "job")
        # Rangées chez les étudiants par le site : aucune n'est écartée par le filtre de titres
        # (deux stages homonymes, à Hong Kong et à Bala Cynwyd, restent deux offres).
        self.assertEqual(len(collected), 9)

    def test_detection_et_identifiant(self) -> None:
        page = '<html data-jibe-search-version="4.11.223" class="no-js rms-node">'
        self.assertEqual(
            jibe.detect("https://careers.sig.com/jobs", page),
            {"slug": "careers.sig.com", "params": {"host": "careers.sig.com"}},
        )
        self.assertIsNone(jibe.detect("https://careers.example.com/jobs", "<html>jobs</html>"))
        self.assertEqual(jibe.posting_id("https://careers.sig.com/jobs/11620?lang=en-us"), "11620")
        self.assertIsNone(jibe.posting_id("https://careers.sig.com/jobs"))


if __name__ == "__main__":
    unittest.main()
