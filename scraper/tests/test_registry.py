"""Registre entreprise → plateforme : le fichier versionné, la table, et ce que le
collecteur en fait."""

from __future__ import annotations

import os
import unittest

import httpx

from sources import registry
from sources.ats import ATSBoardsSource
from sources.boards.core import BoardTarget
from tests.boards_fixtures import replay
from tests.test_boards_eightfold import millennium


class FakeRegistryTable:
    """Ce que rend `source_registry` (lecture seule) ; `error` = table absente."""

    def __init__(self, rows: list[dict] | None = None, error: Exception | None = None) -> None:
        self.rows, self.error = rows or [], error

    def table(self, name: str) -> FakeRegistryTable:
        assert name == "source_registry"
        return self

    def select(self, _columns: str) -> FakeRegistryTable:
        return self

    def eq(self, column: str, value: str) -> FakeRegistryTable:
        self.rows = [row for row in self.rows if row.get(column) == value]
        return self

    def execute(self) -> FakeRegistryTable:
        if self.error:
            raise self.error
        self.data = self.rows
        return self


class RegistryFileTests(unittest.TestCase):
    def test_millennium_campus_est_au_registre(self) -> None:
        by_key = {(t.provider, t.slug): t for t in registry.load_file()}
        mlp = by_key[("eightfold", "campusjobs.mlp.com")]

        self.assertEqual(mlp.name, "Millennium")
        self.assertEqual(mlp.params["domain"], "mlp.com")
        self.assertTrue(mlp.all_titles)  # site campus : tout est collecté
        self.assertEqual(mlp.source, "ats:eightfold:campusjobs.mlp.com")

    def test_millennium_postes_confirmes_est_un_board_general(self) -> None:
        """Le second site de Millennium : filtré par titre, jamais « tout collecter »."""
        by_key = {(t.provider, t.slug): t for t in registry.load_file()}
        main = by_key[("eightfold", "mlp.eightfold.ai")]
        self.assertEqual((main.name, main.params["domain"]), ("Millennium", "mlp.com"))
        self.assertFalse(main.all_titles)

    def test_les_sources_de_l_etape_b_apres_les_decisions_de_ben(self) -> None:
        """13/10 : Google et Susquehanna sont collectées pour tous ; Société Générale,
        G-Research et D. E. Shaw (reprise du contenu interdite) sont collectées pour le
        propriétaire seul. 21/10 : Apple, Two Sigma et Amazon, éteintes le 13/10 parce que
        leurs conditions interdisent l'accès automatisé, sont rallumées sous la règle des
        sources restreintes par leurs CGU (`tos_restricted`, TosRestrictedTests)."""
        collected = {(t.provider, t.slug): t for t in registry.load_file()}
        rows = {(row["provider"], row["slug"]): row for row in registry.rows()}
        off = {key for key, row in rows.items() if not row.get("enabled", True)}
        reserved = {
            ("socgen", "careers.societegenerale.com"),
            ("gresearch", "gresearch.com"),
            ("deshaw", "deshaw.com"),
        }

        self.assertEqual(collected[("google", "google.com/careers")].name, "Google")
        self.assertEqual(
            collected[("jibe", "careers.sig.com")].name, "Susquehanna International Group"
        )
        # Collectées ET réservées : la base ferme leurs offres aux autres comptes (106).
        self.assertTrue(reserved <= set(collected))
        self.assertTrue(all(collected[key].owner_only for key in reserved))
        # Éteinte : Airbus (autorisée par la règle du 21/10, gardée éteinte pour le temps du
        # scan du lundi : ≈ 750 requêtes à la première lecture).
        self.assertEqual(off, {("workday", "ag/Airbus")})
        self.assertTrue(all(provider in registry.providers() for provider, _ in rows))
        self.assertEqual(rows[("deshaw", "deshaw.com")]["company"], "The D. E. Shaw Group")
        # Le site campus de Morgan Stanley (tal.net) sert un défi anti-robot depuis le 13/10 :
        # il n'est plus au registre du tout (un défi ne se contourne pas et ne se resonde pas).
        self.assertFalse(any(provider == "talnet" for provider, _ in rows))

    def test_les_employeurs_francais_de_la_tete_du_classement(self) -> None:
        """13/10, étape D : les conditions du CEA, de Stellantis et de Framatome (Talentsoft)
        interdisent la reprise du contenu, pas la lecture — collectés pour le propriétaire seul
        (chez Stellantis, le site d'offres est resté `jobs.groupe-psa.com`)."""
        collected = {(t.provider, t.slug): t for t in registry.load_file()}
        names = {
            ("talentsoft", "www.emploi.cea.fr"): "CEA",
            ("talentsoft", "jobs.groupe-psa.com"): "Stellantis",
            ("talentsoft", "framatome-career.talent-soft.com"): "Framatome",
        }
        for key, name in names.items():
            self.assertEqual((collected[key].name, collected[key].params["host"]), (name, key[1]))
            self.assertTrue(collected[key].owner_only, key)

    def test_airbus_reste_eteinte(self) -> None:
        """Les conditions d'airbus.com interdisent d'extraire le contenu de « notre Site » : la
        règle du 21/10 l'autoriserait (`tos_restricted`), mais sa première lecture (≈ 750
        requêtes) ne tient pas dans le scan du lundi. La ligne reste écrite, réservée, ÉTEINTE :
        aucune requête ne part."""
        rows = {(row["provider"], row["slug"]): row for row in registry.rows()}
        airbus = rows[("workday", "ag/Airbus")]
        self.assertFalse(airbus.get("enabled", True))
        self.assertTrue(airbus.get("owner_only"))
        self.assertEqual(airbus["params"]["host"], "ag.wd3.myworkdayjobs.com")
        collected = {(t.provider, t.slug) for t in registry.load_file()}
        self.assertNotIn(("workday", "ag/Airbus"), collected)
        self.assertIn("ats:workday:ag/Airbus", registry.reserved_sources())

    def test_les_boards_de_fournisseur_des_employeurs_de_la_tete(self) -> None:
        """13/10, étape D : six employeurs dont l'offre de tête sans texte figure sur leur
        board public, servi par l'API du fournisseur comme les autres boards Greenhouse /
        Lever / Ashby. Ouverts à tous : aucun n'est réservé."""
        collected = {(t.provider, t.slug): t for t in registry.load_file()}
        boards = {
            ("greenhouse", "pinterest"): "Pinterest",
            ("greenhouse", "mongodb"): "MongoDB",
            ("greenhouse", "artefact"): "Artefact",
            ("ashby", "snowflake"): "Snowflake",
            ("ashby", "pinely"): "Pinely",
            ("lever", "rai"): "RAI Institute",
        }
        for key, name in boards.items():
            self.assertEqual(collected[key].name, name)
            self.assertFalse(collected[key].owner_only, key)

    def test_toute_source_reservee_est_une_decision_ecrite(self) -> None:
        """La liste des sources réservées au propriétaire, telle que décidée. En ajouter ou en
        retirer une est une décision (docs/CATALOGUE-PUBLIC.md), pas un effet de bord."""
        self.assertEqual(
            registry.reserved_sources(),
            {
                "ats:socgen:careers.societegenerale.com",
                "ats:gresearch:gresearch.com",
                "ats:deshaw:deshaw.com",
                "ats:workday:ag/Airbus",
                "ats:talentsoft:www.emploi.cea.fr",
                "ats:talentsoft:jobs.groupe-psa.com",
                "ats:talentsoft:framatome-career.talent-soft.com",
                # Restreintes par leurs CGU (21/10) : réservées tant que le réglage global
                # (`KAIRO_TOS_RESTRICTED_PUBLIC`) ne les ouvre pas aux autres comptes.
                "ats:avature:careers.twosigma.com",
                "ats:apple:jobs.apple.com",
                "ats:amazon:amazon.jobs",
                "ats:citadel:www.citadel.com",
                "ats:citadel:www.citadelsecurities.com",
                "ats:meta:www.metacareers.com",
            },
        )

    def test_les_boards_des_startups_ia_sont_ouverts_a_tous(self) -> None:
        """27/10 : décision de Ben, les conditions du SITE de l'employeur ne valent pas pour son
        board chez Greenhouse / Ashby / Lever. Les 17 boards du 26/10 que ces conditions
        avaient fait réserver sont ouverts à tous, sans restriction de passe ; le board campus
        de CTC est en passe saison comme Five Rings."""
        collected = {(t.provider, t.slug): t for t in registry.load_file()}
        for key in (("greenhouse", "emergentlabsinc"), ("greenhouse", "chicagotradingcampus"),
                    ("greenhouse", "chicagotrading"), ("greenhouse", "cresta"),
                    ("greenhouse", "veniceai"), ("greenhouse", "tomorrow"),
                    ("ashby", "genspark"), ("ashby", "scribe"), ("ashby", "arena"),
                    ("ashby", "paraform"), ("ashby", "owner"), ("ashby", "pocket"),
                    ("ashby", "exa"), ("ashby", "monarchmoney"), ("ashby", "pliant"),
                    ("ashby", "deepgram"), ("ashby", "microagi"), ("lever", "controlup")):
            self.assertFalse(collected[key].owner_only, key)
            self.assertFalse(collected[key].tos_restricted, key)
        self.assertTrue(collected[("greenhouse", "chicagotradingcampus")].season)
        self.assertFalse(collected[("greenhouse", "chicagotrading")].season)

    def test_les_boards_d_avant_y_sont_toujours(self) -> None:
        keys = {(t.provider, t.slug) for t in registry.load_file()}
        for key in (("greenhouse", "stripe"), ("ashby", "openai"), ("lever", "spotify"),
                    ("smartrecruiters", "Ubisoft2"), ("greenhouse", "wehrtyou")):
            self.assertIn(key, keys)

    def test_chaque_fournisseur_du_fichier_a_un_connecteur(self) -> None:
        known = registry.providers()
        unknown = {t.provider for t in registry.load_file()} - known
        self.assertEqual(unknown, set())

    def test_une_cle_par_board(self) -> None:
        keys = [(t.provider, t.slug) for t in registry.load_file()]
        self.assertEqual(len(keys), len(set(keys)))


class TosRestrictedTests(unittest.TestCase):
    """Règle de Ben du 21/10 : une source que seules ses CGU interdisent se lit (pages publiques,
    sans connexion, une passe par jour, débit bas, KairoBot) — drapeau `tos_restricted`. Ses
    offres restent au propriétaire tant que le réglage global ne les ouvre pas aux autres
    comptes. Défi anti-robot, connexion, robots.txt qui interdit : toujours non."""

    ROW = {"company": "Two Sigma", "provider": "avature", "slug": "careers.twosigma.com",
           "tos_restricted": True, "season": True}

    def setUp(self) -> None:
        self._env = os.environ.pop("KAIRO_TOS_RESTRICTED_PUBLIC", None)

    def tearDown(self) -> None:
        os.environ.pop("KAIRO_TOS_RESTRICTED_PUBLIC", None)
        if self._env is not None:
            os.environ["KAIRO_TOS_RESTRICTED_PUBLIC"] = self._env

    def test_reservee_au_proprietaire_par_defaut(self) -> None:
        target = registry.target_of(self.ROW)
        self.assertTrue((target.tos_restricted, target.owner_only) == (True, True))

    def test_le_reglage_global_l_ouvre_aux_autres_comptes(self) -> None:
        os.environ["KAIRO_TOS_RESTRICTED_PUBLIC"] = "1"
        self.assertFalse(registry.target_of(self.ROW).owner_only)
        # Une réserve écrite (reprise du contenu interdite) ne s'ouvre jamais par ce réglage.
        self.assertTrue(registry.target_of({**self.ROW, "owner_only": True}).owner_only)

    def test_jamais_plus_d_une_passe_par_jour(self) -> None:
        self.assertFalse(registry.target_of(self.ROW).season)

    def test_les_sources_de_la_regle_du_21_10(self) -> None:
        collected = {(t.provider, t.slug): t for t in registry.load_file()}
        for key in (("avature", "careers.twosigma.com"), ("apple", "jobs.apple.com"),
                    ("amazon", "amazon.jobs"), ("citadel", "www.citadel.com"),
                    ("citadel", "www.citadelsecurities.com"), ("meta", "www.metacareers.com")):
            target = collected[key]
            self.assertTrue(target.tos_restricted and target.owner_only, key)
            self.assertFalse(target.season, key)
        self.assertFalse(any(t.season for t in collected.values() if t.tos_restricted))


class ReservedSourcesTests(unittest.TestCase):
    def test_les_sources_que_le_fichier_reserve_activees_ou_non(self) -> None:
        rows = [
            {"company": "Société Générale", "provider": "socgen",
             "slug": "careers.societegenerale.com", "owner_only": True},
            {"company": "G-Research", "provider": "gresearch", "slug": "gresearch.com",
             "owner_only": True, "enabled": False},
            {"company": "DRW", "provider": "greenhouse", "slug": "drweng"},
        ]
        self.assertEqual(
            registry.reserved_sources(rows),
            {"ats:socgen:careers.societegenerale.com", "ats:gresearch:gresearch.com"},
        )


class RegistryMergeTests(unittest.TestCase):
    FILE = [BoardTarget("greenhouse", "Acme", "acme")]

    def test_les_sources_ajoutees_par_les_comptes_s_ajoutent_au_fichier(self) -> None:
        db = FakeRegistryTable([
            {"provider": "workday", "slug": "globex/Careers", "company": "Globex",
             "params": {"host": "globex.wd1.myworkdayjobs.com", "tenant": "globex",
                        "site": "Careers"}, "all_titles": False, "status": "active",
             "origin": "user"},
            {"provider": "greenhouse", "slug": "acme", "company": "Acme (doublon)",
             "params": {}, "all_titles": False, "status": "active", "origin": "user"},
            {"provider": "lever", "slug": "initech", "company": "Initech",
             "params": {}, "all_titles": False, "status": "paused"},
            # Board audité retiré du fichier mais encore dans la table : le fichier fait foi.
            {"provider": "ashby", "slug": "hooli", "company": "Hooli", "origin": "audit",
             "params": {}, "all_titles": False, "status": "active"},
        ])
        targets = registry.targets(db, file_targets=self.FILE)

        self.assertEqual([(t.provider, t.slug, t.name) for t in targets], [
            ("greenhouse", "acme", "Acme"),  # le fichier fait foi sur un doublon
            ("workday", "globex/Careers", "Globex"),
        ])
        self.assertEqual(targets[1].params["tenant"], "globex")

    def test_table_absente_le_fichier_suffit(self) -> None:
        """Migration 095 pas encore appliquée : la collecte tourne sur le fichier."""
        db = FakeRegistryTable(error=RuntimeError("relation source_registry does not exist"))
        self.assertEqual(registry.targets(db, file_targets=self.FILE), self.FILE)
        self.assertEqual(registry.targets(None, file_targets=self.FILE), self.FILE)


class CollectorTests(unittest.TestCase):
    """Le collecteur parcourt le registre et note ce qu'il a vu, board par board."""

    def collector(self, targets: list[BoardTarget], *routes) -> ATSBoardsSource:
        http, _ = replay(*routes)
        return ATSBoardsSource(
            {"ats": {"include_title_terms": ["quantitative researcher"]}},
            targets=targets, http=http,
        )

    def test_un_board_campus_est_collecte_sans_filtre_de_titres(self) -> None:
        mlp = BoardTarget(
            "eightfold", "Millennium", "campusjobs.mlp.com",
            params={"host": "campusjobs.mlp.com", "domain": "mlp.com"}, all_titles=True,
        )
        source = self.collector([mlp], millennium)
        offers = source.fetch()

        # Les 3 annonces dont le détail est enregistré, « Compliance Analyst » comprise.
        self.assertEqual(len(offers), 3)
        self.assertIn("Compliance Analyst", {o.title for o in offers})
        board = source.stats["boards"]["ats:eightfold:campusjobs.mlp.com"]
        self.assertEqual(board["listed"], 45)
        self.assertEqual(board["kept"], 3)
        self.assertEqual(board["errors"], 42)
        self.assertGreater(board["requests"], 45)

    def test_un_board_qui_tombe_n_arrete_pas_les_autres(self) -> None:
        down = BoardTarget(
            "eightfold", "Globex", "jobs.globex.example",
            params={"host": "jobs.globex.example", "domain": "globex.example"},
        )
        mlp = BoardTarget(
            "eightfold", "Millennium", "campusjobs.mlp.com",
            params={"host": "campusjobs.mlp.com", "domain": "mlp.com"}, all_titles=True,
        )
        source = self.collector([down, mlp], millennium)
        offers = source.fetch()

        self.assertEqual(len(offers), 3)
        down_source = "ats:eightfold:jobs.globex.example"
        self.assertTrue(any(e.startswith(f"{down_source} — ") for e in source.errors))
        self.assertEqual(source.stats["boards"][down_source]["kept"], 0)
        self.assertIn("error", source.stats["boards"][down_source])

    def test_une_annonce_deja_au_catalogue_n_est_pas_relue(self) -> None:
        mlp = BoardTarget(
            "eightfold", "Millennium", "campusjobs.mlp.com",
            params={"host": "campusjobs.mlp.com", "domain": "mlp.com"}, all_titles=True,
        )
        http, seen = replay(millennium)
        source = ATSBoardsSource(
            {"ats": {}}, targets=[mlp], http=http,
            known_urls={"https://campusjobs.mlp.com/careers/job/755957962398"},
        )
        offers = source.fetch()

        self.assertNotIn("2027 Quantitative Researcher Intern, Zug", {o.title for o in offers})
        details = [r.url.path for r in seen if r.url.path.startswith("/api/apply/v2/jobs/")]
        self.assertNotIn("/api/apply/v2/jobs/755957962398", details)
        self.assertEqual(source.stats["boards"][mlp.source]["known"], 1)

    def test_fournisseur_inconnu(self) -> None:
        source = self.collector([BoardTarget("taleo", "Acme", "acme")])
        self.assertEqual(source.fetch(), [])
        self.assertIn("fournisseur inconnu: taleo", source.errors[0])

    def test_greenhouse_lever_et_ashby_passent_aussi_par_le_client_poli(self) -> None:
        """Même débit, même identité, même robots.txt que les connecteurs."""
        payload = {"jobs": [{"id": 1, "title": "Quantitative Researcher",
                             "location": {"name": "London"},
                             "absolute_url": "https://boards.greenhouse.io/acme/jobs/1"}]}
        agents: list[str] = []

        def greenhouse(request: httpx.Request) -> httpx.Response:
            agents.append(request.headers["user-agent"])
            return httpx.Response(200, json=payload)

        http, seen = replay(greenhouse)
        source = ATSBoardsSource(
            {"ats": {"include_title_terms": ["quantitative researcher"]}},
            targets=[BoardTarget("greenhouse", "Acme", "acme"),
                     BoardTarget("greenhouse", "Globex", "globex")],
            http=http,
        )
        offers = source.fetch()

        self.assertEqual(
            [o.source for o in offers], ["ats:greenhouse:acme", "ats:greenhouse:globex"]
        )
        self.assertEqual(source.stats["boards"]["ats:greenhouse:acme"]["kept"], 1)
        self.assertEqual(len(seen), 2)
        self.assertTrue(all("KairoBot/1.0" in agent for agent in agents))
        # Deux boards, un seul hôte : la seconde requête a attendu son tour.
        self.assertEqual(http.requests["boards-api.greenhouse.io"], 3)  # robots.txt + 2 boards

    def test_un_board_campus_greenhouse_est_collecte_sans_filtre_de_titres(self) -> None:
        """`all_titles` vaut pour Greenhouse, Lever et Ashby comme pour les connecteurs : le
        board « University » de Radix publie « Quantitative Technologist (Full-Time - C++
        Developer) », qu'aucun terme du filtre ne dit étudiant."""
        payload = {"jobs": [
            {"id": 1, "title": "Quantitative Technologist (Full-Time - C++ Developer)",
             "location": {"name": "Chicago"},
             "absolute_url": "https://job-boards.greenhouse.io/radixuniversity/jobs/1"},
            {"id": 2, "title": "Quantitative Technologist (C++ Intern)",
             "location": {"name": "Chicago"},
             "absolute_url": "https://job-boards.greenhouse.io/radixuniversity/jobs/2"},
        ]}
        http, _ = replay(lambda request: httpx.Response(200, json=payload))
        config = {"ats": {"include_title_terms": ["quantitative researcher"]}}
        campus = BoardTarget("greenhouse", "Radix Trading", "radixuniversity", all_titles=True)
        general = BoardTarget("greenhouse", "Radix Trading", "radixexperienced")
        offers = ATSBoardsSource(config, targets=[campus, general], http=http).fetch()
        by_board = {}
        for offer in offers:
            by_board.setdefault(offer.source, []).append(offer.title)
        self.assertEqual(len(by_board["ats:greenhouse:radixuniversity"]), 2)
        self.assertEqual(by_board["ats:greenhouse:radixexperienced"],
                         ["Quantitative Technologist (C++ Intern)"])

    def test_un_board_refuse_par_le_robots_txt_de_son_api_est_note_pas_force(self) -> None:
        http, seen = replay(
            lambda request: httpx.Response(200, json={"jobs": []}),
            robots="User-agent: *\nDisallow: /\n",
        )
        source = ATSBoardsSource({"ats": {}}, targets=[BoardTarget("lever", "Acme", "acme")],
                                 http=http)
        self.assertEqual(source.fetch(), [])
        self.assertEqual(seen, [])
        self.assertIn("robots.txt", source.stats["boards"]["ats:lever:acme"]["error"])


if __name__ == "__main__":
    unittest.main()
