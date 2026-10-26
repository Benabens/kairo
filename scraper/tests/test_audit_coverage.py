"""Audit de couverture : appariement source ↔ catalogue et mise en tableau."""

from __future__ import annotations

import unittest

import httpx

import audit_coverage as audit
from sources.boards.core import BoardTarget, Stub
from tests.boards_fixtures import load_json, replay


def stub(posting: str, title: str, **extra) -> Stub:
    url = f"https://campusjobs.mlp.com/careers/job/{posting}"
    return Stub(id=posting, title=title, location="Paris, France", url=url, **extra)


class PostingKeyTests(unittest.TestCase):
    """Une annonce se reconnaît à son identifiant, quelle que soit la forme de l'adresse."""

    def test_greenhouse_sous_toutes_ses_formes(self) -> None:
        for url in (
            "https://job-boards.greenhouse.io/janestreet/jobs/8589868002",
            "https://boards.greenhouse.io/spacex/jobs/8589868002?gh_jid=8589868002",
            "https://www.janestreet.com/join-jane-street/apply/8589868002?gh_jid=8589868002",
            "https://www.optiver.com/join-us/jobs/8589868002/?gh_jid=8589868002",
        ):
            self.assertEqual(audit.posting_key(url), "8589868002", url)

    def test_connecteurs(self) -> None:
        self.assertEqual(
            audit.posting_key("https://campusjobs.mlp.com/careers/job/755957778850?domain=mlp.com"),
            "755957778850",
        )
        self.assertEqual(
            audit.posting_key(
                "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite"
                "/job/UK-Cambridge/CPU-Compiler-Intern---2027_JR2027251"
            ),
            "JR2027251",
        )
        self.assertEqual(
            audit.posting_key(
                "https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/210765547"
            ),
            "210765547",
        )

    def test_adresse_sans_identifiant_connu(self) -> None:
        url = "https://www.linkedin.com/jobs/view/4312345678"
        self.assertEqual(audit.posting_key(url), url)


class CoverageTests(unittest.TestCase):
    SOURCE = [
        stub("755957778850", "2027 Quantitative Researcher Intern, Paris"),
        stub("755957962398", "2027 Quantitative Researcher Intern, Zug"),
        stub("755945162198", "Compliance Analyst"),
    ]

    def test_avant_la_collecte_rien_n_est_couvert(self) -> None:
        """Les reprises LinkedIn et les ajouts à la main d'un compte ne comptent pas."""
        catalogue = [
            {"source": "linkedin", "title": "Quantitative Researcher", "kind": "job",
             "url": "https://www.linkedin.com/jobs/view/1", "private": False},
            {"source": "custom:manual", "title": "2027 Quantitative Researcher Intern, Paris",
             "kind": "internship", "private": True,
             "url": "https://campusjobs.mlp.com/careers/job/755957778850"},
        ]
        row = audit.coverage("Millennium", self.SOURCE, catalogue, campus=True)

        self.assertEqual(row.at_source, 3)  # board campus : tout est compté
        self.assertEqual(row.direct, 0)
        self.assertEqual(row.matched, 0)
        self.assertEqual(row.percent, 0)
        self.assertEqual(row.copies, 1)
        self.assertEqual(row.private, 1)

    def test_apres_la_collecte(self) -> None:
        catalogue = [
            {"source": "ats:eightfold:campusjobs.mlp.com", "title": s.title, "kind": "internship",
             "url": s.url, "private": False}
            for s in self.SOURCE
        ]
        row = audit.coverage("Millennium", self.SOURCE, catalogue, campus=True)
        self.assertEqual((row.at_source, row.matched, row.percent), (3, 3, 100))

    def test_sur_un_board_general_seules_les_offres_etudiantes_comptent(self) -> None:
        source = [
            stub("1", "Software Engineer Intern"),
            stub("2", "Staff Software Engineer"),
            stub("3", "Software QA Engineer", student=True),  # « New College Graduate »
        ]
        row = audit.coverage("Acme", source, [], campus=False)
        self.assertEqual(row.at_source, 2)

    def test_les_stages_ouverts_a_la_source_et_dans_kairo(self) -> None:
        """Le tableau des firmes de tête (20/10) : stages à la source, stages ouverts dans Kairo
        (toutes sources, ni expirés ni privés), dont ceux venus de la page carrière."""
        source = [
            stub("1", "Software Engineer Intern"),
            stub("2", "2027 Quantitative Researcher Intern, Zug"),
            stub("3", "Software QA Engineer", student=True),  # premier poste, pas un stage
        ]
        catalogue = [
            {"source": "ats:eightfold:x", "title": "Software Engineer Intern",
             "space": "internship", "url": source[0].url, "private": False, "expired": False},
            {"source": "linkedin", "title": "Quant Intern", "space": "internship",
             "url": "https://www.linkedin.com/jobs/view/9", "private": False, "expired": False},
            {"source": "linkedin", "title": "Old Intern", "space": "internship",
             "url": "https://www.linkedin.com/jobs/view/8", "private": False, "expired": True},
            {"source": "ats:eightfold:x", "title": "Staff Engineer", "space": "job",
             "url": "https://campusjobs.mlp.com/careers/job/7", "private": False, "expired": False},
            {"source": "custom:manual", "title": None, "kind": None, "url": None, "private": True},
        ]
        row = audit.coverage("Acme", source, catalogue, campus=False)
        self.assertEqual((row.interns_source, row.interns_open, row.interns_direct), (2, 2, 1))
        unmeasured = audit.coverage("Citadel", None, catalogue, campus=False)
        self.assertEqual((unmeasured.interns_source, unmeasured.interns_open), (None, 2))

    def test_source_non_mesuree(self) -> None:
        row = audit.coverage("Citadel", None, [], campus=False)
        self.assertIsNone(row.at_source)
        self.assertIsNone(row.percent)


class CatalogueSqlTests(unittest.TestCase):
    def test_rien_d_une_offre_privee_ne_sort_de_la_base(self) -> None:
        sql = audit.catalogue_sql([{"name": "Millennium", "aliases": ["Millennium"]}])
        for column in ("title", "url", "kind"):
            self.assertIn(f"case when o.added_by is null then o.{column} end", sql)
        self.assertNotIn("user_id", sql)
        self.assertNotIn("o.added_by,", sql)
        self.assertIn("('Millennium', 'millennium')", sql)


class SourceListingTests(unittest.TestCase):
    """L'audit liste un board Ashby ou Lever comme le collecteur le lit : la même API, les
    mêmes adresses d'annonce (réponses enregistrées le 26/10/2026, réduites aux champs lus)."""

    def test_board_ashby(self) -> None:
        def ashby(request: httpx.Request) -> httpx.Response | None:
            if request.url.path == "/posting-api/job-board/afterquery":
                return httpx.Response(200, json=load_json("ashby/afterquery_job_board.json"))
            return None

        http, seen = replay(ashby)
        target = BoardTarget(provider="ashby", name="AfterQuery", slug="afterquery")
        stubs = audit.source_listing(http, target)

        self.assertEqual(
            [(s.title, s.location) for s in stubs],
            [
                ("AI/ML Research Intern", "San Francisco"),
                ("Software Engineering Intern", "San Francisco"),
                ("Strategic Projects Lead", "San Francisco"),
            ],
        )
        self.assertEqual(
            stubs[0].url,
            "https://jobs.ashbyhq.com/afterquery/00cd591f-6894-4259-83b6-36c999351dde",
        )
        self.assertEqual(audit.posting_key(stubs[0].url), "00cd591f-6894-4259-83b6-36c999351dde")
        self.assertEqual(str(seen[0].url.host), "api.ashbyhq.com")

    def test_une_annonce_ashby_non_listee_n_est_pas_comptee(self) -> None:
        """Le collecteur l'écarte (`isListed`), l'audit aussi. Aucun board lu le 26/10 n'en
        avait : la réponse enregistrée est reprise avec sa deuxième annonce retirée de la liste."""
        board = load_json("ashby/afterquery_job_board.json")
        board["jobs"][1]["isListed"] = False

        def ashby(request: httpx.Request) -> httpx.Response | None:
            if request.url.path == "/posting-api/job-board/afterquery":
                return httpx.Response(200, json=board)
            return None

        http, _ = replay(ashby)
        target = BoardTarget(provider="ashby", name="AfterQuery", slug="afterquery")
        titles = [s.title for s in audit.source_listing(http, target)]
        self.assertEqual(titles, ["AI/ML Research Intern", "Strategic Projects Lead"])

    def test_board_lever(self) -> None:
        def lever(request: httpx.Request) -> httpx.Response | None:
            if request.url.path == "/v0/postings/luxurypresence":
                return httpx.Response(200, json=load_json("lever/luxurypresence_postings.json"))
            return None

        http, seen = replay(lever)
        target = BoardTarget(provider="lever", name="Luxury Presence", slug="luxurypresence")
        stubs = audit.source_listing(http, target)

        self.assertEqual(
            [(s.title, s.location) for s in stubs],
            [("Account Executive (Austin, TX)", "Austin, TX"),
             ("Client Experience Specialist", "Austin, TX")],
        )
        self.assertEqual(
            audit.posting_key(stubs[1].url), "a955a8ec-9eac-431e-99b4-f87fc8f86bda"
        )
        self.assertEqual(str(seen[0].url.host), "api.lever.co")


class PlatformLabelTests(unittest.TestCase):
    """La plateforme n'est jamais supposée : ce qui n'a pas été vu est dit tel quel."""

    def test_source_qui_repond(self) -> None:
        self.assertEqual(
            audit.platform_label(["eightfold"], ["eightfold"], ""),
            "eightfold (API vérifiée, empreinte sur la page)",
        )
        self.assertEqual(audit.platform_label(["greenhouse"], [], ""), "greenhouse (API vérifiée)")

    def test_empreinte_seule(self) -> None:
        self.assertEqual(
            audit.platform_label([], ["avature"], ""), "avature (empreinte sur la page)"
        )

    def test_page_lue_sans_empreinte(self) -> None:
        self.assertEqual(audit.platform_label([], [], ""), "site maison (aucune empreinte)")

    def test_page_illisible_la_plateforme_reste_inconnue(self) -> None:
        self.assertEqual(
            audit.platform_label([], [], "page carrière : HTTP 403"), "non établie (page non lue)"
        )


class PartialCoverageTests(unittest.TestCase):
    def test_une_source_qui_ne_voit_pas_tout_le_dit(self) -> None:
        """Société Générale : le sitemap ne donne pas le contrat, des stages au titre de
        poste échappent à la collecte. Le rapport le porte, à côté du compte."""
        from sources.boards.core import BoardTarget
        from tests.boards_fixtures import replay
        from tests.test_boards_socgen import socgen_site

        http, _ = replay(socgen_site)
        company = {
            "name": "Société Générale",
            "careers_url": "https://careers.societegenerale.com/rechercher",
            "partial": "des stages au titre de poste ne sont pas vus",
        }
        target = BoardTarget("socgen", "Société Générale", "careers.societegenerale.com")
        row = audit.audit_company(http, company, [target], [])

        self.assertEqual(row.at_source, 3)  # deux « stage », un V.I.E. ; pas les deux postes
        self.assertIn(
            "COUVERTURE PARTIELLE — des stages au titre de poste ne sont pas vus", row.note
        )
        self.assertNotIn("NON COUVERT", row.note)


class ReservedSourceNoteTests(unittest.TestCase):
    def test_une_source_reservee_au_proprietaire_est_dite_telle(self) -> None:
        """Société Générale est collectée, mais pour le propriétaire seul : le rapport le dit,
        pour qu'on ne lise pas sa couverture comme celle de tous les comptes."""
        from sources.boards.core import BoardTarget
        from tests.boards_fixtures import replay
        from tests.test_boards_socgen import socgen_site

        http, _ = replay(socgen_site)
        company = {"name": "Société Générale",
                   "careers_url": "https://careers.societegenerale.com/rechercher"}
        target = BoardTarget("socgen", "Société Générale", "careers.societegenerale.com",
                             owner_only=True)
        row = audit.audit_company(http, company, [target], [])
        self.assertIn("réservée au propriétaire", row.note)

        open_target = BoardTarget("socgen", "Société Générale", "careers.societegenerale.com")
        http, _ = replay(socgen_site)
        self.assertNotIn("réservée", audit.audit_company(http, company, [open_target], []).note)


class NoProbeTests(unittest.TestCase):
    def test_un_site_qui_interdit_les_robots_n_est_pas_lu_par_l_audit(self) -> None:
        """Les conditions d'Apple, de Dassault Systèmes… interdisent tout accès automatisé :
        l'audit ne va pas lire leur page carrière pour y chercher une plateforme."""
        from tests.boards_fixtures import replay

        http, seen = replay(lambda request: None)
        company = {
            "name": "Dassault Systèmes",
            "careers_url": "https://www.3ds.com/careers",
            "probe": False,
            "uncovered": "ses conditions interdisent robots et outils d'extraction",
        }
        row = audit.audit_company(http, company, [], [])

        self.assertEqual(seen, [])
        self.assertIn("non lue", row.platform)
        self.assertIn("NON COUVERT — ses conditions interdisent robots", row.note)


class ReportTests(unittest.TestCase):
    def test_tableau(self) -> None:
        rows = [
            audit.Row("Millennium", platform="eightfold", at_source=45, direct=45, matched=45,
                      copies=56, private=4),
            audit.Row("Citadel", platform="site maison", at_source=None, direct=0, matched=0,
                      copies=12, private=0, note="pas d'API"),
        ]
        table = audit.render(rows)
        self.assertIn("| Millennium | eightfold | 45 | 45 | 45 | 100 % | 56 |", table)
        self.assertIn("| Citadel | site maison | n/d | 0 | 0 | — | 12 |", table)
        self.assertIn("| 12 | n/d | 0 (0) |", table)  # stages : à la source, dans Kairo
        self.assertIn("pas d'API", table)


if __name__ == "__main__":
    unittest.main()
