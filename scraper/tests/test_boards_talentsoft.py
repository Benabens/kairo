"""Connecteur Talentsoft (Cegid), contre des extraits enregistrés des sites du CEA et de
Stellantis."""

from __future__ import annotations

import unittest

import httpx

from scoring.geo import city_key, countries_of
from sources.boards import talentsoft
from sources.boards.core import BoardTarget, Stub, classify, is_student
from tests.boards_fixtures import load, replay

_HOST = "www.emploi.cea.fr"
CEA = BoardTarget(provider="talentsoft", name="CEA", slug=_HOST, params={"host": _HOST})
_LIST = "/offre-de-emploi/liste-offres.aspx"
# Une liste sans offre, telle que le site la titre.
_EMPTY_LIST = "<html><head><title>X - Résultat (0 offres, page 1)</title></head></html>"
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

    def contracts_asked(self, front_page: str) -> list[str]:
        """Les contrats dont la liste est demandée, pour une page d'accueil de la liste."""

        def site(request: httpx.Request) -> httpx.Response:
            if "facet_Contract" in request.url.params:
                return httpx.Response(200, text=_EMPTY_LIST)
            return httpx.Response(200, text=front_page)

        http, seen = replay(site)
        talentsoft.listing(http, CEA)
        return [r.url.params["facet_Contract"] for r in seen if "facet_Contract" in r.url.params]

    def test_contrats_etudiants_des_autres_sites(self) -> None:
        """Chaque client nomme ses contrats : « Apprentissage » et « Contrat VIE » chez
        Stellantis, « Contrat prof. » et « VIE » chez Framatome. CDI et CDD ne sont pas lus."""
        self.assertEqual(
            self.contracts_asked(load("talentsoft/psa_list.html")), ["579", "1871", "1873"]
        )
        self.assertEqual(
            self.contracts_asked(load("talentsoft/framatome_list.html")),
            ["13109", "13112", "13094", "13099"],
        )

    def test_un_libelle_qui_ressemble_a_un_contrat_etudiant_n_en_est_pas_un(self) -> None:
        """Le libellé ENTIER doit être un contrat étudiant : « Fonctionnaire stagiaire »,
        « Contrat projet » et « Assurance vie » n'en sont pas."""
        page = load("talentsoft/framatome_list.html")
        for label in ("Fonctionnaire stagiaire", "Contrat projet", "Assurance vie"):
            self.assertIn(">CDD (36)<", page)
            lookalike = page.replace(">CDD (36)<", f">{label} (36)<")
            self.assertNotIn("13105", self.contracts_asked(lookalike), label)

    def test_une_liste_qui_annonce_des_offres_et_n_en_montre_aucune(self) -> None:
        """Cartes renommées, page d'erreur en 200 : la liste annonce 394 stages et n'en montre
        aucun. C'est une erreur du board, pas un board vide."""

        def site(request: httpx.Request) -> httpx.Response:
            if "facet_Contract" not in request.url.params:
                return httpx.Response(200, text=load("talentsoft/cea_list.html"))
            body = load("talentsoft/cea_stage_page1.html")
            self.assertIn("ts-offer-card", body)
            return httpx.Response(200, text=body.replace("ts-offer-card", "ts-carte"))

        http, _ = replay(site)
        with self.assertRaises(ValueError):
            talentsoft.listing(http, CEA)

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
        self.assertIsNone(offer.posted_at)  # la fiche du CEA ne donne pas de date de parution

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

    def test_le_lieu_ne_prend_ni_une_seconde_zone_ni_un_champ_voisin(self) -> None:
        """Une offre ouverte dans deux zones : la première seule fait le lieu. Un champ
        « Site internet » ou « Lieu de formation » n'est pas la ville."""
        host = "framatome-career.talent-soft.com"
        target = BoardTarget(provider="talentsoft", name="X", slug=host, params={"host": host})
        stub = Stub(
            id="1", title="Stage", location="", url=f"https://{host}/offre-de-emploi/emploi-a_1.aspx"
        )
        page = load("talentsoft/framatome_offer_27786.html")
        zone = "France, Bourgogne-Franche-Comté, Saône et loire (71)"
        self.assertIn(f">{zone}</p>", page)
        two = page.replace(f">{zone}</p>", f">{zone}<br />France, Ile-de-France, Paris (75)</p>")
        self.assertIn("\tSite\n", page)
        zones_only = "Saône et loire (71), Bourgogne-Franche-Comté, France"
        cases = {
            two: f"Le Creusot, {zones_only}",
            page.replace("\tSite\n", "\tSite internet\n"): zones_only,
            page.replace("\tSite\n", "\tLieu de formation\n"): zones_only,
        }
        for body, place in cases.items():

            def site(request: httpx.Request, body: str = body) -> httpx.Response:
                return httpx.Response(200, text=body)

            http, _ = replay(site)
            self.assertEqual(talentsoft.detail(http, target, stub).location, place)

    def test_un_champ_qui_designe_une_personne_n_entre_pas_dans_le_texte(self) -> None:
        """Les libellés que les clients donnent à un contact : aucun n'est repris."""
        host = "framatome-career.talent-soft.com"
        target = BoardTarget(provider="talentsoft", name="X", slug=host, params={"host": host})
        stub = Stub(
            id="1", title="Stage", location="", url=f"https://{host}/offre-de-emploi/emploi-a_1.aspx"
        )
        page = load("talentsoft/framatome_offer_27786.html")
        self.assertIn("Déplacements", page)
        labels = (
            "Chargé de recrutement", "Chargée de recrutement", "Demandeur", "Encadrant",
            "Maître de stage", "Mail", "Tél.", "Contact", "Tuteur", "Responsable hiérarchique",
        )  # fmt: skip
        for label in labels:
            with self.subTest(label=label):
                body = page.replace("Déplacements", label)

                def site(request: httpx.Request, body: str = body) -> httpx.Response:
                    return httpx.Response(200, text=body)

                http, _ = replay(site)
                text = talentsoft.detail(http, target, stub).description
                self.assertNotIn(label, text)
                self.assertNotIn("Occasionnels", text)

    def test_un_stage_dont_le_titre_ne_le_dit_pas(self) -> None:
        """Le contrat de la fiche est « Stage » : c'est un stage, quel que soit son titre."""
        host = "framatome-career.talent-soft.com"
        target = BoardTarget(provider="talentsoft", name="X", slug=host, params={"host": host})
        stub = Stub(
            id="1", title="x", location="", url=f"https://{host}/offre-de-emploi/emploi-a_1.aspx"
        )
        page = load("talentsoft/framatome_offer_27786.html")
        title = "Stage - Ingénieur calculs CFD"
        self.assertIn(title, page)
        body = page.replace(title, "Ingénieur calculs CFD")

        def site(request: httpx.Request) -> httpx.Response:
            return httpx.Response(200, text=body)

        http, _ = replay(site)
        self.assertEqual(talentsoft.detail(http, target, stub).kind, "internship")

    def test_le_contrat_se_lit_pour_lui_meme(self) -> None:
        """« Stage » en type de contrat fait un stage ; le mot anglais « stage » au milieu d'un
        titre n'en fait toujours pas un."""
        self.assertEqual(classify("Ingénieur calculs CFD", "Stage"), "internship")
        self.assertTrue(is_student("Ingénieur calculs CFD", "Stage"))
        self.assertEqual(classify("Early Stage Investor", "Full time"), "job")
        self.assertEqual(classify("Ingénieur calculs CFD", "CDI"), "job")

    def test_la_date_de_parution_quand_la_fiche_la_donne(self) -> None:
        """Framatome affiche la date de parution, dans la langue de l'OFFRE et non de la page :
        « 13/10/2026 » (français), « 18.06.2026 » (allemand), « 9/29/2026 » (anglais, mois
        d'abord) — relevés du 13/10/2026 sur trois offres ; la fiche enregistrée est rejouée avec
        chacun des trois blocs. Un jour et un mois qu'on ne peut pas départager : pas de date."""
        host = "framatome-career.talent-soft.com"
        target = BoardTarget(provider="talentsoft", name="X", slug=host, params={"host": host})
        stub = Stub(
            id="1", title="Stage", location="", url=f"https://{host}/offre-de-emploi/emploi-a_1.aspx"
        )
        page = load("talentsoft/framatome_offer_27786.html")
        french = ("Date de parution", "13/10/2026")
        self.assertIn(french[0], page)
        self.assertIn(french[1], page)
        seen = {
            french: "2026-10-13",
            ("Datum der Veröffentlichung", "18.06.2026"): "2026-06-18",
            ("Publication date", "9/29/2026"): "2026-09-29",
            ("Publication date", "3/4/2026"): None,
        }
        for (label, shown), expected in seen.items():
            with self.subTest(shown=shown):
                body = page.replace(french[0], label).replace(french[1], shown)

                def site(request: httpx.Request, body: str = body) -> httpx.Response:
                    return httpx.Response(200, text=body)

                http, _ = replay(site)
                self.assertEqual(talentsoft.detail(http, target, stub).posted_at, expected)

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
        self.assertEqual(
            talentsoft.posting_id("https://www.emploi.cea.fr/job/job-internship-x_42102.aspx"),
            "42102",
        )
        self.assertEqual(
            talentsoft.posting_id("https://www.emploi.cea.fr/pages/offre/DetailOffre.aspx?idoffre=7"),
            "7",
        )
        # Une adresse en `_<n>.aspx` qui n'a pas la forme d'une offre Talentsoft : pas un numéro.
        for other in (
            "https://careers.example.com/JobDetail_2.aspx?JobID=101",
            "https://www.example.com/news/article_15.aspx",
        ):
            self.assertIsNone(talentsoft.posting_id(other), other)
