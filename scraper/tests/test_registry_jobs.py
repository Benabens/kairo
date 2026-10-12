"""Passes du registre : demandes « suivre une entreprise », synchronisation du fichier,
santé des boards, description des offres ajoutées à la main."""

from __future__ import annotations

import unittest

import httpx

import registry_jobs as jobs
from sources.boards.core import BoardTarget
from sources.boards.http import Blocked
from tests.boards_fixtures import load, replay
from tests.fakes import FakeDb
from tests.test_boards_eightfold import millennium

ALICE = "user-alice"
MLP_JOB = "https://campusjobs.mlp.com/careers/job/755957962398"
PUBLIC = [(2, 1, 6, "", ("93.184.216.34", 443))]
PRIVATE = [(2, 1, 6, "", ("10.0.0.5", 443))]


def resolver(answer):
    return lambda host, port, *args, **kwargs: answer


def request(url: str = MLP_JOB, **cols) -> dict:
    return {"id": f"req-{len(url)}", "user_id": ALICE, "url": url, "status": "pending",
            "company": None, "reason": None, "registry_id": None, "processed_at": None, **cols}


def millennium_site(req: httpx.Request) -> httpx.Response | None:
    """Le site campus : ses pages HTML (extrait réel) et son API (enregistrée)."""
    if req.url.host == "campusjobs.mlp.com" and req.url.path.startswith("/careers/job/"):
        return httpx.Response(200, text=load("eightfold/mlp_job_page_excerpt.html"))
    return millennium(req)


def run(db: FakeDb, *routes, resolve=PUBLIC, robots: str | None = None, **kwargs) -> list[dict]:
    http, seen = replay(*routes, robots=robots)
    run.seen = seen
    return jobs.process_requests(db, http, resolve=resolver(resolve), **kwargs)


class FollowRequestTests(unittest.TestCase):
    def test_une_page_carriere_eightfold_entre_au_registre_et_le_compte_la_suit(self) -> None:
        db = FakeDb({"source_request": [request(company="Millennium")]})
        verdicts = run(db, millennium_site)

        self.assertEqual([v["status"] for v in verdicts], ["accepted"])
        (board,) = db.store["source_registry"]
        self.assertEqual(
            (board["provider"], board["slug"], board["company"], board["origin"], board["status"]),
            ("eightfold", "campusjobs.mlp.com", "Millennium", "user", "active"),
        )
        self.assertEqual(board["params"], {"host": "campusjobs.mlp.com", "domain": "mlp.com"})
        self.assertEqual(board["last_count"], 45)  # validée : la source répond et rend des offres
        self.assertIsNotNone(board["validated_at"])
        self.assertEqual(
            db.store["company_follow"], [{"user_id": ALICE, "registry_id": board["id"]}]
        )
        done = db.store["source_request"][0]
        self.assertEqual((done["status"], done["registry_id"]), ("accepted", board["id"]))
        self.assertIsNotNone(done["processed_at"])

    def test_une_source_deja_au_registre_n_est_pas_doublee(self) -> None:
        known = {"id": "reg-1", "provider": "eightfold", "slug": "campusjobs.mlp.com",
                 "company": "Millennium", "status": "active"}
        db = FakeDb({"source_request": [request()], "source_registry": [known]})
        verdicts = run(db, millennium_site)

        self.assertEqual(verdicts[0]["status"], "accepted")
        self.assertEqual(len(db.store["source_registry"]), 1)
        self.assertEqual(db.store["company_follow"], [{"user_id": ALICE, "registry_id": "reg-1"}])
        # Déjà connue : on ne redemande pas ses 45 annonces au site pour la valider.
        self.assertFalse(any("/api/apply" in r.url.path for r in run.seen))

    def test_plateforme_non_reconnue(self) -> None:
        def plain(req: httpx.Request) -> httpx.Response:
            return httpx.Response(200, text="<html><title>Jobs</title>rien ici</html>")

        db = FakeDb({"source_request": [request("https://careers.example.com/jobs")]})
        verdicts = run(db, plain)

        self.assertEqual(verdicts[0]["status"], "rejected")
        self.assertIn("Plateforme non reconnue", db.store["source_request"][0]["reason"])
        self.assertNotIn("source_registry", db.store)

    def test_une_source_sans_offre_n_entre_pas(self) -> None:
        def empty(req: httpx.Request) -> httpx.Response | None:
            if req.url.path == "/api/apply/v2/jobs":
                return httpx.Response(200, json={"count": 0, "positions": []})
            if req.url.path.startswith("/careers"):
                return httpx.Response(200, text=load("eightfold/mlp_job_page_excerpt.html"))
            return None

        db = FakeDb({"source_request": [request()]})
        verdicts = run(db, empty)
        self.assertEqual(verdicts[0]["status"], "rejected")
        self.assertIn("aucune offre", db.store["source_request"][0]["reason"])
        self.assertNotIn("source_registry", db.store)

    def test_une_adresse_interne_n_est_jamais_lue(self) -> None:
        db = FakeDb({"source_request": [request("https://intranet.example/careers")]})
        verdicts = run(db, millennium_site, resolve=PRIVATE)

        self.assertEqual(verdicts[0]["status"], "rejected")
        self.assertIn("publique", db.store["source_request"][0]["reason"])
        self.assertEqual(run.seen, [])  # aucune requête n'est partie

    def test_un_site_qui_refuse_les_robots_est_respecte(self) -> None:
        db = FakeDb({"source_request": [request()]})
        verdicts = run(db, millennium_site, robots="User-agent: *\nDisallow: /\n")
        self.assertEqual(verdicts[0]["status"], "rejected")
        self.assertIn("robots", db.store["source_request"][0]["reason"])

    def test_un_board_greenhouse_se_reconnait_a_son_adresse(self) -> None:
        def greenhouse(req: httpx.Request) -> httpx.Response | None:
            if req.url.host != "boards-api.greenhouse.io":
                return None
            if req.url.path == "/v1/boards/drweng":
                return httpx.Response(200, json={"name": "DRW"})
            return httpx.Response(200, json={"jobs": [
                {"id": 1, "title": "Quantitative Trading Intern", "location": {"name": "Chicago"},
                 "absolute_url": "https://job-boards.greenhouse.io/drweng/jobs/1"},
            ]})

        url = "https://job-boards.greenhouse.io/drweng/jobs/7284341002?gh_src=x"
        db = FakeDb({"source_request": [request(url, company="drw trading")]})
        verdicts = run(db, greenhouse)

        self.assertEqual(verdicts[0]["status"], "accepted")
        (board,) = db.store["source_registry"]
        # Le nom que donne la plateforme passe devant celui qu'a saisi le compte.
        self.assertEqual((board["provider"], board["slug"], board["company"]),
                         ("greenhouse", "drweng", "DRW"))

    def test_cinq_demandes_au_plus_par_passe(self) -> None:
        pending = [request(f"https://careers.example.com/jobs/{i}", id=f"r{i}") for i in range(8)]
        db = FakeDb({"source_request": pending})
        verdicts = run(db, lambda req: httpx.Response(200, text="<html></html>"), limit=5)
        self.assertEqual(len(verdicts), 5)
        self.assertEqual(sum(r["status"] == "pending" for r in db.store["source_request"]), 3)


class PublicAddressTests(unittest.TestCase):
    def check(self, url: str, answer=PUBLIC) -> None:
        jobs.public_address(url, resolve=resolver(answer))

    def test_https_public(self) -> None:
        self.check("https://campusjobs.mlp.com/careers")

    def test_tout_le_reste_est_refuse(self) -> None:
        for url in (
            "http://campusjobs.mlp.com/careers",  # pas https
            "https://user:secret@campusjobs.mlp.com/",  # identifiants dans l'adresse
            "https://campusjobs.mlp.com:8443/careers",  # port exotique
            "https://127.0.0.1/careers",  # adresse IP en clair
            "https://[::1]/careers",
            "https://localhost/careers",
        ):
            with self.assertRaises(Blocked, msg=url):
                self.check(url)

    def test_un_nom_qui_resout_vers_un_reseau_interne(self) -> None:
        for answer in (PRIVATE, [(2, 1, 6, "", ("169.254.169.254", 443))],
                       [(2, 1, 6, "", ("127.0.0.1", 443))], []):
            with self.assertRaises(Blocked):
                self.check("https://metadata.example/careers", answer)


class CompanyNameTests(unittest.TestCase):
    def test_ordre_de_confiance(self) -> None:
        html = '<meta property="og:site_name" content="Millennium Careers">'
        self.assertEqual(jobs.company_name("campusjobs.mlp.com", html, "saisi"), "Millennium")
        self.assertEqual(jobs.company_name("campusjobs.mlp.com", "", "Millennium "), "Millennium")
        self.assertEqual(jobs.company_name("campusjobs.mlp.com", "", None), "Mlp")
        self.assertEqual(jobs.company_name("nvidia.wd5.myworkdayjobs.com", "", None), "Nvidia")


class RegistrySyncTests(unittest.TestCase):
    FILE = [
        {"company": "Millennium", "provider": "eightfold", "slug": "campusjobs.mlp.com",
         "all_titles": True, "params": {"host": "campusjobs.mlp.com", "domain": "mlp.com"},
         "careers_url": "https://campusjobs.mlp.com/careers"},
        {"company": "DRW", "provider": "greenhouse", "slug": "drweng"},
    ]

    def test_le_fichier_entre_dans_la_table_sans_toucher_aux_sources_des_comptes(self) -> None:
        db = FakeDb({"source_registry": [
            {"id": "reg-user", "provider": "workday", "slug": "globex/Careers",
             "company": "Globex", "origin": "user", "status": "active", "params": {}},
            {"id": "reg-old", "provider": "greenhouse", "slug": "drweng", "company": "Drw",
             "origin": "user", "status": "broken", "params": {}, "all_titles": False,
             "careers_url": None},
        ]})
        report = jobs.sync_registry(db, rows=self.FILE)

        self.assertEqual(report, {"inserted": 1, "updated": 1, "unchanged": 0})
        by_slug = {row["slug"]: row for row in db.store["source_registry"]}
        self.assertEqual(by_slug["campusjobs.mlp.com"]["origin"], "audit")
        self.assertTrue(by_slug["campusjobs.mlp.com"]["all_titles"])
        # Une source demandée par un compte puis auditée : le fichier fait foi, elle repart.
        drw = by_slug["drweng"]
        self.assertEqual((drw["company"], drw["origin"], drw["status"]), ("DRW", "audit", "active"))
        self.assertEqual(by_slug["globex/Careers"]["company"], "Globex")
        self.assertEqual(jobs.sync_registry(db, rows=self.FILE)["unchanged"], 2)  # rejouable


class HealthTests(unittest.TestCase):
    def test_la_sante_suit_le_journal_du_scan(self) -> None:
        db = FakeDb({"source_registry": [
            {"id": "a", "provider": "eightfold", "slug": "campusjobs.mlp.com", "origin": "audit",
             "status": "active", "fail_count": 2},
            {"id": "b", "provider": "workday", "slug": "globex/Careers", "origin": "user",
             "status": "active", "fail_count": 4},
            {"id": "c", "provider": "greenhouse", "slug": "drweng", "origin": "audit",
             "status": "active", "fail_count": 0},
        ]})
        jobs.record_health(db, {
            "ats:eightfold:campusjobs.mlp.com": {"listed": 45, "kept": 3, "errors": 0},
            "ats:workday:globex/Careers": {"kept": 0, "error": "HTTPStatusError: 404"},
        }, now="2026-10-13T06:10:00+00:00")
        by_id = {row["id"]: row for row in db.store["source_registry"]}

        self.assertEqual((by_id["a"]["last_count"], by_id["a"]["fail_count"]), (45, 0))
        self.assertEqual(by_id["a"]["last_ok_at"], "2026-10-13T06:10:00+00:00")
        # Cinquième échec d'affilée d'une source demandée par un compte : elle est écartée.
        self.assertEqual((by_id["b"]["status"], by_id["b"]["fail_count"]), ("broken", 5))
        self.assertEqual(by_id["b"]["last_error"], "HTTPStatusError: 404")
        self.assertNotIn("last_run_at", by_id["c"])  # absente du scan : inchangée


class AfterScanTests(unittest.TestCase):
    """Après un scan : la réconciliation n'est qu'un essai à blanc, sauf accord explicite."""

    class Rpc:
        def __init__(self) -> None:
            self.calls: list[dict] = []
            self.store: dict = {}

        def rpc(self, name: str, params: dict):
            self.calls.append({"name": name, **params})
            return self

        def execute(self):
            self.data = [{"action": "à relier", "private_id": "p", "catalogue_id": "c"}]
            return self

        def table(self, name: str):
            return FakeDb(self.store).table(name)

    def test_par_defaut_rien_n_est_relie(self) -> None:
        client = self.Rpc()
        jobs.after_scan(client, {}, apply_reconcile=False)
        self.assertEqual(client.calls, [
            {"name": "kairo_reconcile_private_offers", "p_user": None, "p_apply": False}
        ])

    def test_sur_accord_explicite_les_offres_sont_reliees(self) -> None:
        client = self.Rpc()
        jobs.after_scan(client, {}, apply_reconcile=True)
        self.assertTrue(client.calls[0]["p_apply"])


class EnrichTests(unittest.TestCase):
    MLP = BoardTarget("eightfold", "Millennium", "campusjobs.mlp.com",
                      params={"host": "campusjobs.mlp.com", "domain": "mlp.com"}, all_titles=True)

    def offer(self, **cols) -> dict:
        return {"id": "p1", "added_by": ALICE, "source": "custom:manual", "url": MLP_JOB,
                "title": "QR Intern (saisi à la main)", "description": None, "posted_at": None,
                "deadline": None, **cols}

    def test_la_description_vient_de_l_annonce(self) -> None:
        db = FakeDb({"opportunity": [self.offer()]})
        http, _ = replay(millennium)
        self.assertEqual(jobs.enrich_private_offers(db, http, [self.MLP]), 1)

        (row,) = db.store["opportunity"]
        self.assertIn("you may submit a maximum of 2 applications", row["description"])
        self.assertEqual(row["posted_at"], "2026-08-07")
        self.assertEqual(row["title"], "QR Intern (saisi à la main)")  # la saisie du compte reste

    def test_rien_n_est_lu_hors_des_sites_du_registre(self) -> None:
        elsewhere = self.offer(url="https://careers.example.com/careers/job/755957962398")
        db = FakeDb({"opportunity": [elsewhere]})
        http, seen = replay(millennium)
        self.assertEqual(jobs.enrich_private_offers(db, http, [self.MLP]), 0)
        self.assertEqual(seen, [])

    def test_une_description_deja_la_et_une_offre_du_catalogue_ne_sont_pas_touchees(self) -> None:
        db = FakeDb({"opportunity": [
            self.offer(id="p2", description="écrite par le compte"),
            self.offer(id="c1", added_by=None, source="ats:eightfold:campusjobs.mlp.com"),
        ]})
        http, seen = replay(millennium)
        self.assertEqual(jobs.enrich_private_offers(db, http, [self.MLP]), 0)
        self.assertEqual(seen, [])

    def test_une_description_trop_longue_est_coupee_a_la_borne_des_offres_privees(self) -> None:
        def huge(req: httpx.Request) -> httpx.Response:
            return httpx.Response(200, json={
                "id": 755957962398, "name": "X", "location": "Zug",
                "job_description": "<p>" + "mot " * 9000 + "</p>",
            })

        db = FakeDb({"opportunity": [self.offer()]})
        http, _ = replay(huge)
        jobs.enrich_private_offers(db, http, [self.MLP])
        self.assertLessEqual(len(db.store["opportunity"][0]["description"]), 20000)


if __name__ == "__main__":
    unittest.main()
