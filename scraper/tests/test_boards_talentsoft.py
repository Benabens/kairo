"""Connecteur Talentsoft (Cegid), contre des extraits enregistrés des sites du CEA et de
Stellantis."""

from __future__ import annotations

import unittest

import httpx

from scoring.geo import city_key, countries_of
from sources.boards import talentsoft
from sources.boards.core import BoardTarget, Stub
from tests.boards_fixtures import load, replay

_HOST = "www.emploi.cea.fr"
CEA = BoardTarget(provider="talentsoft", name="CEA", slug=_HOST, params={"host": _HOST})
_LIST = "/offre-de-emploi/liste-offres.aspx"
_OFFER = (
    "/offre-de-emploi/emploi-stage-suivi-experimental-du-metabolisme-de-vegetaux-par-"
    "spectroscopie-infrarouge-h-f_42102.aspx"
)


def cea(request: httpx.Request) -> httpx.Response | None:
    """www.emploi.cea.fr tel qu'il répondait le 13/10/2026 : la liste de toutes les offres
    (pour ses facettes de contrat), deux pages de la liste « Stage » et une offre. Le site
    comptait 394 stages ; le total annoncé est ramené à ce qui est rejoué (deux pages)."""
    if request.url.host != "www.emploi.cea.fr":
        return None
    params = request.url.params
    if request.url.path == _LIST:
        contract, page = params.get("facet_Contract"), params.get("page", "1")
        if contract is None:
            return httpx.Response(200, text=load("talentsoft/cea_list.html"))
        if contract == "579" and page in ("1", "2"):
            body = load(f"talentsoft/cea_stage_page{page}.html")
            assert "(394 offres" in body
            return httpx.Response(200, text=body.replace("(394 offres", "(20 offres"))
        if contract == "1292":  # Alternance : 3 offres annoncées, aucune enregistrée
            body = load("talentsoft/cea_stage_page2.html").replace("(394 offres", "(0 offres")
            return httpx.Response(200, text=body.split('<div id="main"')[0] + "</body></html>")
        return None
    if request.url.path == _OFFER:
        return httpx.Response(200, text=load("talentsoft/cea_offer_42102.html"))
    return None


class TalentsoftListingTests(unittest.TestCase):
    def test_les_contrats_etudiants_du_site_page_apres_page(self) -> None:
        """Le site range lui-même ses offres par contrat : « Stage » et « Alternance » sont
        lues, « CDI », « CDD » et « Post-doctorat » ne le sont pas."""
        http, seen = replay(cea)
        stubs = talentsoft.listing(http, CEA)

        self.assertEqual([stub.id for stub in stubs], ["42102", "41650", "41649", "41558", "41557"])
        self.assertTrue(all(stub.student for stub in stubs))
        asked = [(r.url.params.get("facet_Contract"), r.url.params.get("page")) for r in seen]
        self.assertEqual(asked[0], (None, None))  # une page pour connaître les contrats du site
        # « Stage » sur deux pages, « Alternance » sur une.
        self.assertCountEqual(asked[1:], [("579", None), ("579", "2"), ("1292", None)])

    def test_titre_lieu_et_adresse(self) -> None:
        http, _ = replay(cea)
        stub = talentsoft.listing(http, CEA)[1]

        self.assertEqual(
            stub.title,
            "Stage - Bac+5 - Modèles numériques de l’endommagement dans les composites CMC - H/F",
        )
        self.assertEqual(stub.location, "Monts, Indre et Loire (37)")
        self.assertEqual(
            stub.url,
            "https://www.emploi.cea.fr/offre-de-emploi/emploi-stage-bac-5-modeles-numeriques-de-l-"
            "endommagement-dans-les-composites-cmc-h-f_41650.aspx",
        )

    def test_contrats_etudiants_d_un_autre_site(self) -> None:
        """Stellantis nomme ses contrats autrement : « Apprentissage », « Contrat VIE »."""
        contracts = talentsoft.student_contracts(load("talentsoft/psa_list.html"))
        self.assertEqual(
            contracts, [("579", "Stage"), ("1871", "Apprentissage"), ("1873", "Contrat VIE")]
        )

    def test_une_page_en_erreur_ou_sans_contrat_n_est_pas_un_board_vide(self) -> None:
        def down(request: httpx.Request) -> httpx.Response | None:
            return httpx.Response(503, text="Service Unavailable")

        def restyled(request: httpx.Request) -> httpx.Response | None:
            return httpx.Response(200, text="<html><body>Nos offres</body></html>")

        for route in (down, restyled):
            http, _ = replay(route)
            with self.assertRaises((httpx.HTTPStatusError, ValueError)):
                talentsoft.listing(http, CEA)


class TalentsoftDetailTests(unittest.TestCase):
    def offer(self):
        http, _ = replay(cea)
        stub = talentsoft.listing(http, CEA)[0]
        return talentsoft.detail(http, CEA, stub)

    def test_une_offre(self) -> None:
        offer = self.offer()

        self.assertEqual(
            offer.title,
            "Stage - Suivi expérimental du métabolisme de végétaux par spectroscopie "
            "infrarouge H/F",
        )
        self.assertEqual(offer.company, "CEA")
        self.assertEqual(offer.location, "Grenoble, Isère (38), Auvergne-Rhône-Alpes, France")
        self.assertEqual(offer.kind, "internship")
        self.assertEqual(offer.source, "ats:talentsoft:www.emploi.cea.fr")
        self.assertIsNone(offer.posted_at)  # la fiche ne donne pas de date de publication

    def test_le_texte_garde_les_champs_de_la_fiche_et_leur_nom(self) -> None:
        """La fiche est une suite de champs étiquetés : durée, diplôme préparé, langues,
        disponibilité… Ce sont eux qui disent si un bachelor peut postuler."""
        text = self.offer().description

        self.assertIn("Nous rejoindre, pour quoi faire ?", text)
        self.assertIn("Profil du candidat : Qu'attendons-nous de vous ?", text)
        self.assertIn("Durée du contrat (en mois) : 6 mois", text)
        self.assertIn("Diplôme préparé : Bac+5 - Diplôme École d'ingénieurs", text)
        self.assertIn("Disponibilité du poste : 01/02/2027", text)
        self.assertNotIn("<p>", text)

    def test_le_lieu_d_une_fiche_sur_trois_sites(self) -> None:
        """La ville (à défaut le site), puis la zone géographique du site, de la plus précise
        à la plus large. Stellantis fait commencer sa zone par « Europe » ; Framatome n'a pas
        de champ « Ville », seulement « Site »."""
        places = {
            "jobs.groupe-psa.com": (
                "psa_offer_19972",
                "POISSY, Yvelines (78), Ile-de-France, France, Europe",
                "poissy",
            ),
            "framatome-career.talent-soft.com": (
                "framatome_offer_27786",
                "Le Creusot, Saône et loire (71), Bourgogne-Franche-Comté, France",
                "le creusot",
            ),
        }
        for host, (fixture, place, city) in places.items():
            with self.subTest(host=host):

                def site(request: httpx.Request, fixture: str = fixture) -> httpx.Response:
                    return httpx.Response(200, text=load(f"talentsoft/{fixture}.html"))

                http, _ = replay(site)
                target = BoardTarget(
                    provider="talentsoft", name="X", slug=host, params={"host": host}
                )
                url = f"https://{host}/offre-de-emploi/emploi-stage_1.aspx"
                stub = Stub(id="1", title="Stage", location="", url=url)
                offer = talentsoft.detail(http, target, stub)

                self.assertEqual(offer.location, place)
                self.assertEqual(city_key(offer.location), city)
                self.assertEqual(countries_of(offer.location), ("FR",))

    def test_detection_et_identifiant(self) -> None:
        self.assertEqual(
            talentsoft.detect("https://framatome-career.talent-soft.com/accueil.aspx", ""),
            {
                "slug": "framatome-career.talent-soft.com",
                "params": {"host": "framatome-career.talent-soft.com"},
            },
        )
        self.assertEqual(
            talentsoft.detect("https://www.emploi.cea.fr/", load("talentsoft/cea_list.html")),
            {"slug": "www.emploi.cea.fr", "params": {"host": "www.emploi.cea.fr"}},
        )
        self.assertIsNone(talentsoft.detect("https://example.com/offres", "<html></html>"))
        self.assertEqual(talentsoft.posting_id(f"https://www.emploi.cea.fr{_OFFER}"), "42102")
        self.assertEqual(
            talentsoft.posting_id(
                "https://www.emploi.cea.fr/Pages/Offre/detailoffre.aspx?idOffre=42102&LCID=1036"
            ),
            "42102",
        )
        self.assertIsNone(talentsoft.posting_id(f"https://www.emploi.cea.fr{_LIST}"))
