"""Connecteur Eightfold, contre les réponses enregistrées de Millennium (campus) et de
Morgan Stanley (variante « PCSX » de l'API)."""

from __future__ import annotations

import unittest

import httpx

from sources.boards import eightfold
from sources.boards.core import BoardTarget, Stub, collect
from tests.boards_fixtures import load, load_json, replay

MLP = BoardTarget(
    provider="eightfold",
    name="Millennium",
    slug="campusjobs.mlp.com",
    params={"host": "campusjobs.mlp.com", "domain": "mlp.com"},
    all_titles=True,
)
MORGAN_STANLEY = BoardTarget(
    provider="eightfold",
    name="Morgan Stanley",
    slug="morganstanley.eightfold.ai",
    params={"host": "morganstanley.eightfold.ai", "domain": "morganstanley.com"},
    all_titles=True,
)


def millennium(request: httpx.Request) -> httpx.Response | None:
    """Le site campus de Millennium tel qu'il répondait le 12/10/2026."""
    if request.url.host != "campusjobs.mlp.com":
        return None
    path = request.url.path
    if path == "/api/apply/v2/jobs":
        # Le site rend 10 annonces par page quel que soit `num`.
        start = int(request.url.params.get("start", "0"))
        return httpx.Response(200, json=load_json(f"eightfold/mlp_jobs_start{min(start, 50)}.json"))
    if path == "/careers/sitemap.xml":
        return httpx.Response(200, text=load("eightfold/mlp_sitemap.xml"))
    if path.startswith("/api/apply/v2/jobs/"):
        posting_id = path.rsplit("/", 1)[1]
        try:
            return httpx.Response(200, json=load_json(f"eightfold/mlp_job_{posting_id}.json"))
        except FileNotFoundError:
            return httpx.Response(404, json={"message": "Position not found"})
    return None


def morgan_stanley(request: httpx.Request) -> httpx.Response | None:
    if request.url.host != "morganstanley.eightfold.ai":
        return None
    path = request.url.path
    if path.startswith("/api/apply/v2/jobs"):
        return httpx.Response(403, json={"message": "Not authorized for PCSX"})
    if path == "/api/pcsx/search":
        start = int(request.url.params.get("start", "0"))
        page = load_json("eightfold/ms_pcsx_search_start0.json")
        if start:
            page = {"status": 200, "data": {"positions": [], "count": page["data"]["count"]}}
        return httpx.Response(200, json=page)
    if path == "/api/pcsx/position_details":
        posting_id = request.url.params["position_id"]
        return httpx.Response(200, json=load_json(f"eightfold/ms_pcsx_position_{posting_id}.json"))
    return None


class EightfoldListingTests(unittest.TestCase):
    def test_millennium_campus_rend_ses_45_annonces(self) -> None:
        """La liste paginée en saute une (44 distinctes, une en double) : le sitemap la rend."""
        http, _ = replay(millennium)
        stubs = eightfold.listing(http, MLP)

        ids = [stub.id for stub in stubs]
        self.assertEqual(len(ids), 45)
        self.assertEqual(len(set(ids)), 45)
        # « 2027 Quantitative Researcher Intern, Paris » : absente des cinq pages de la liste.
        self.assertIn("755957778850", ids)

    def test_url_canonique_stable_sur_l_hote_du_site(self) -> None:
        http, _ = replay(millennium)
        by_id = {stub.id: stub for stub in eightfold.listing(http, MLP)}

        zug = by_id["755957962398"]
        self.assertEqual(zug.title, "2027 Quantitative Researcher Intern, Zug")
        self.assertEqual(zug.location, "Baar, Zug, Switzerland")
        # La liste donne mlp.eightfold.ai, le détail campusjobs.mlp.com : une seule forme.
        self.assertEqual(zug.url, "https://campusjobs.mlp.com/careers/job/755957962398")
        self.assertEqual(zug.posted_at, "2026-08-07")

    def test_ne_demande_jamais_plus_que_le_necessaire(self) -> None:
        http, seen = replay(millennium)
        eightfold.listing(http, MLP)
        # 5 pages de liste + le sitemap, pas une seconde passe.
        self.assertEqual(len(seen), 6)

    def test_variante_pcsx(self) -> None:
        """Morgan Stanley refuse l'API v2 (« Not authorized for PCSX ») et répond en PCSX."""
        http, seen = replay(morgan_stanley)
        stubs = eightfold.listing(http, MORGAN_STANLEY)

        self.assertEqual(len(stubs), 10)
        first = stubs[0]
        self.assertEqual(first.id, "549800110625")
        self.assertEqual(first.location, "Mumbai, Maharashtra, India")
        self.assertEqual(first.url, "https://morganstanley.eightfold.ai/careers/job/549800110625")
        self.assertEqual(first.posted_at, "2026-10-12")
        self.assertEqual(seen[0].url.path, "/api/apply/v2/jobs")
        self.assertTrue(all(r.url.path == "/api/pcsx/search" for r in seen[1:]))


class EightfoldBigBoardTests(unittest.TestCase):
    """Un site de plus de 500 annonces n'est pas lu en entier : on y cherche les mots
    étudiants (Morgan Stanley en comptait 1 279 le 12/10/2026)."""

    BIG = BoardTarget(
        provider="eightfold",
        name="Morgan Stanley",
        slug="morganstanley.eightfold.ai",
        params={"host": "morganstanley.eightfold.ai", "domain": "morganstanley.com"},
    )

    @staticmethod
    def big_site(request: httpx.Request) -> httpx.Response | None:
        if request.url.host != "morganstanley.eightfold.ai":
            return None
        if request.url.path == "/api/apply/v2/jobs":
            return httpx.Response(403, json={"message": "Not authorized for PCSX"})
        if request.url.path != "/api/pcsx/search":
            return None
        page = load_json("eightfold/ms_pcsx_search_start0.json")
        query = request.url.params.get("query", "")
        start = int(request.url.params.get("start", "0"))
        if not query:  # la page d'ouverture annonce le vrai total du site
            page["data"]["count"] = 1279
        elif query != "intern" or start:
            page = {"status": 200, "data": {"positions": [], "count": 0}}
        return httpx.Response(200, json=page)

    def test_recherche_par_mots_au_lieu_de_tout_lire(self) -> None:
        http, seen = replay(self.big_site)
        stubs = eightfold.listing(http, self.BIG)

        searches = [r.url.params.get("query", "") for r in seen if "pcsx" in r.url.path]
        self.assertEqual(searches[0], "")  # une page pour connaître la taille du site
        self.assertEqual(set(searches[1:]), {
            "intern", "graduate", "student", "apprentice", "trainee", "new grad",
        })
        self.assertEqual(len(stubs), 10)
        self.assertLess(len(seen), 12)  # et non les 128 pages du site
        self.assertFalse(any("sitemap" in r.url.path for r in seen))


    def test_recherche_relue_quand_elle_rend_moins_que_le_total_annonce(self) -> None:
        """Pages décalées par une publication en cours de lecture (176 annonces lues chez
        Microsoft pour 180, le 12/10/2026) : une recherche n'a pas de sitemap pour la
        compléter, elle est relue une fois. Décalage fabriqué à partir de la réponse réelle."""
        positions = load_json("eightfold/ms_pcsx_search_start0.json")["data"]["positions"][:3]
        reads = {"second_page": 0}

        def shifting(request: httpx.Request) -> httpx.Response | None:
            query = request.url.params.get("query", "")
            start = int(request.url.params.get("start", "0"))
            if request.url.path != "/api/pcsx/search" or query != "intern":
                return self.big_site(request)
            if start == 0:
                batch = positions[:2]
            else:  # d'abord la deuxième annonce une seconde fois, puis la troisième
                reads["second_page"] += 1
                batch = positions[1:2] if reads["second_page"] == 1 else positions[2:3]
            data = {"positions": batch, "count": 3}
            return httpx.Response(200, json={"status": 200, "data": data})

        http, seen = replay(shifting)
        stubs = eightfold.listing(http, self.BIG)

        self.assertEqual({stub.id for stub in stubs}, {str(p["id"]) for p in positions})
        interns = [r for r in seen if r.url.params.get("query") == "intern"]
        self.assertEqual(len(interns), 4)  # deux pages, relues une fois


class EightfoldDetailTests(unittest.TestCase):
    def test_annonce_complete(self) -> None:
        http, _ = replay(millennium)
        stub = next(s for s in eightfold.listing(http, MLP) if s.id == "755957962398")
        offer = eightfold.detail(http, MLP, stub)

        self.assertEqual(offer.title, "2027 Quantitative Researcher Intern, Zug")
        self.assertEqual(offer.company, "Millennium")
        self.assertEqual(offer.location, "Baar, Zug, Switzerland")
        self.assertEqual(offer.url, "https://campusjobs.mlp.com/careers/job/755957962398")
        self.assertEqual(offer.source, "ats:eightfold:campusjobs.mlp.com")
        self.assertEqual(offer.kind, "internship")
        self.assertEqual(offer.posted_at, "2026-08-07")
        self.assertIn("you may submit a maximum of 2 applications", offer.description)
        self.assertNotIn("<p>", offer.description)
        self.assertGreater(len(offer.description), 1500)

    def test_annonce_connue_du_seul_sitemap(self) -> None:
        """Sans titre dans la liste : tout vient du détail."""
        http, _ = replay(millennium)
        stub = next(s for s in eightfold.listing(http, MLP) if s.id == "755957778850")
        offer = eightfold.detail(http, MLP, stub)

        self.assertEqual(offer.title, "2027 Quantitative Researcher Intern, Paris")
        self.assertEqual(offer.location, "Paris, France")
        self.assertEqual(offer.kind, "internship")

    def test_poste_non_etudiant_classe_emploi(self) -> None:
        http, _ = replay(millennium)
        stub = next(s for s in eightfold.listing(http, MLP) if s.id == "755945162198")
        self.assertEqual(eightfold.detail(http, MLP, stub).kind, "job")

    def test_detail_pcsx(self) -> None:
        http, _ = replay(morgan_stanley)
        stub = eightfold.listing(http, MORGAN_STANLEY)[0]
        offer = eightfold.detail(http, MORGAN_STANLEY, stub)

        self.assertEqual(offer.company, "Morgan Stanley")
        self.assertEqual(offer.location, "Mumbai, Maharashtra, India")
        self.assertIn("Morgan Stanley is an industry leader", offer.description)
        self.assertEqual(offer.source, "ats:eightfold:morganstanley.eightfold.ai")


    def test_detail_d_une_annonce_connue_par_sa_seule_adresse_sur_un_site_pcsx(self) -> None:
        """Ajout à la main : pas de liste avant le détail, donc pas d'API connue d'avance."""
        http, seen = replay(morgan_stanley)
        stub = Stub(id="549800110625", title="", location="",
                    url="https://morganstanley.eightfold.ai/careers/job/549800110625")
        offer = eightfold.detail(http, MORGAN_STANLEY, stub)

        self.assertIn("Morgan Stanley is an industry leader", offer.description)
        self.assertEqual([r.url.path for r in seen], [
            "/api/apply/v2/jobs/549800110625", "/api/pcsx/position_details",
        ])


class EightfoldCollectTests(unittest.TestCase):
    def test_un_detail_casse_ne_bloque_pas_le_board(self) -> None:
        """Seuls 3 détails sont enregistrés : les 42 autres répondent 404, le board continue."""
        http, _ = replay(millennium)
        errors: list[str] = []
        offers = collect(eightfold, http, MLP, wanted=lambda _title: True, errors=errors)

        self.assertEqual({o.title for o in offers}, {
            "2027 Quantitative Researcher Intern, Zug",
            "2027 Quantitative Researcher Intern, Paris",
            "Compliance Analyst",
        })
        self.assertEqual(len(errors), 42)
        self.assertTrue(all(e.startswith("ats:eightfold:campusjobs.mlp.com:") for e in errors))

    def test_le_filtre_de_titres_evite_les_details_inutiles(self) -> None:
        http, seen = replay(millennium)
        offers = collect(
            eightfold, http, MLP, wanted=lambda title: "Zug" in title or "Paris" in title, errors=[]
        )
        details = [r for r in seen if r.url.path.startswith("/api/apply/v2/jobs/")]

        self.assertEqual(sorted(o.location for o in offers), ["Baar, Zug, Switzerland",
                                                              "Paris, France"])
        # Zug (titre connu par la liste) + l'annonce sans titre du sitemap : 2 détails, pas 45.
        self.assertEqual(len(details), 2)


class EightfoldDetectTests(unittest.TestCase):
    def test_url_d_annonce_sur_domaine_maison(self) -> None:
        html = load("eightfold/mlp_job_page_excerpt.html")  # extrait de la vraie page
        found = eightfold.detect("https://campusjobs.mlp.com/careers/job/755957962398", html)
        self.assertEqual(found, {
            "slug": "campusjobs.mlp.com",
            "params": {"host": "campusjobs.mlp.com", "domain": "mlp.com"},
        })

    def test_url_eightfold_ai_avec_domaine_en_parametre(self) -> None:
        found = eightfold.detect("https://mlp.eightfold.ai/careers?domain=mlp.com&pid=42", "")
        self.assertEqual(found["params"], {"host": "mlp.eightfold.ai", "domain": "mlp.com"})

    def test_page_sans_empreinte_eightfold(self) -> None:
        self.assertIsNone(eightfold.detect("https://example.com/careers", "<html>jobs</html>"))

    def test_identifiant_d_annonce_dans_les_deux_formes_d_url(self) -> None:
        self.assertEqual(
            eightfold.posting_id("https://campusjobs.mlp.com/careers/job/755957962398"),
            "755957962398",
        )
        self.assertEqual(
            eightfold.posting_id(
                "https://campusjobs.mlp.com/careers/job/755957962398-2027-quant-zug?domain=mlp.com"
            ),
            "755957962398",
        )
        self.assertEqual(
            eightfold.posting_id("https://mlp.eightfold.ai/careers?pid=755957962398&domain=mlp.com"),
            "755957962398",
        )
        self.assertIsNone(eightfold.posting_id("https://campusjobs.mlp.com/careers"))


if __name__ == "__main__":
    unittest.main()
