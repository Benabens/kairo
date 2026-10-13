"""Passes du registre : demandes « suivre une entreprise », synchronisation du fichier,
santé des boards, description des offres ajoutées à la main."""

from __future__ import annotations

import unittest

import httpx

import registry_jobs as jobs
from sources.boards.core import BoardTarget
from tests.boards_fixtures import load, load_json, replay
from tests.fakes import FakeDb
from tests.test_boards_eightfold import millennium, morgan_stanley
from tests.test_boards_workday import nvidia

ALICE = "user-alice"
MLP_JOB = "https://campusjobs.mlp.com/careers/job/755957962398"
NVIDIA_JOB = (
    "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite"
    "/job/UK-Cambridge/CPU-Compiler-Intern---2027_JR2027251?source=jobboardlinkedin"
)
PUBLIC = ["93.184.216.34"]
PRIVATE = ["10.0.0.5"]


def resolver(answer):
    return lambda _host: answer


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
    def test_un_site_workday_entre_au_registre_et_le_compte_le_suit(self) -> None:
        db = FakeDb({"source_request": [request(NVIDIA_JOB, company="Un nom saisi par le compte")]})
        verdicts = run(db, nvidia)

        self.assertEqual([v["status"] for v in verdicts], ["accepted"])
        (board,) = db.store["source_registry"]
        self.assertEqual(
            (board["provider"], board["slug"], board["origin"], board["status"]),
            ("workday", "nvidia/NVIDIAExternalCareerSite", "user", "active"),
        )
        self.assertEqual(board["params"]["host"], "nvidia.wd5.myworkdayjobs.com")
        self.assertEqual(board["last_count"], 80)  # validée : la source répond et rend des offres
        self.assertIsNotNone(board["validated_at"])
        # Le nom vaut pour TOUS les comptes : jamais celui qu'un compte a saisi.
        self.assertEqual(board["company"], "Nvidia")
        self.assertEqual(
            db.store["company_follow"], [{"user_id": ALICE, "registry_id": board["id"]}]
        )
        done = db.store["source_request"][0]
        self.assertEqual((done["status"], done["registry_id"]), ("accepted", board["id"]))
        self.assertIsNotNone(done["processed_at"])

    def test_une_source_reservee_au_proprietaire_ne_se_suit_pas(self) -> None:
        """Le board est au registre, mais réservé (106) : un autre compte ne peut pas le
        suivre — il ne verrait aucune de ses offres. Rien n'est écrit pour lui."""
        db = FakeDb({
            "source_request": [request(NVIDIA_JOB)],
            "source_registry": [
                {"id": "reg-1", "provider": "workday", "slug": "nvidia/NVIDIAExternalCareerSite",
                 "company": "NVIDIA", "status": "active", "origin": "audit", "owner_only": True},
            ],
        })
        verdicts = run(db, nvidia)

        self.assertEqual([v["status"] for v in verdicts], ["rejected"])
        self.assertIn("pas ouverte", verdicts[0]["reason"])
        self.assertEqual(db.store.get("company_follow", []), [])

    def test_une_cle_voisine_d_une_source_reservee_n_entre_pas_non_plus(self) -> None:
        """La réserve porte sur une clé exacte ; un compte ne doit pas la contourner en
        demandant le même site sous une autre casse, ou un autre site du même hôte."""
        for slug in ("NVIDIA/NVIDIAExternalCareerSite", "nvidia/AutreSite"):
            db = FakeDb({
                "source_request": [request(NVIDIA_JOB)],
                "source_registry": [
                    {"id": "reg-1", "provider": "workday", "slug": slug, "company": "NVIDIA",
                     "status": "paused", "origin": "audit", "owner_only": True,
                     "params": {"host": "nvidia.wd5.myworkdayjobs.com"}},
                ],
            })
            verdicts = run(db, nvidia)
            self.assertEqual([v["status"] for v in verdicts], ["rejected"], slug)
            self.assertEqual(len(db.store["source_registry"]), 1, slug)  # rien d'ajouté

    def test_une_demande_en_verification_apprend_que_la_source_est_reservee(self) -> None:
        """Une demande attend une relecture ; entre-temps la source est réservée. Elle est
        close (elle ne compte plus dans les dix demandes ouvertes du compte)."""
        db = FakeDb({
            "source_request": [request(NVIDIA_JOB, status="review")],
            "source_registry": [
                {"id": "reg-1", "provider": "workday", "slug": "nvidia/NVIDIAExternalCareerSite",
                 "company": "NVIDIA", "status": "active", "origin": "audit", "owner_only": True},
            ],
        })
        run(db, nvidia)
        (done,) = db.store["source_request"]
        self.assertEqual(done["status"], "rejected")
        self.assertIn("pas ouverte", done["reason"])

    def test_un_site_eightfold_heberge_par_eightfold_est_accepte(self) -> None:
        url = "https://morganstanley.eightfold.ai/careers?domain=morganstanley.com"
        db = FakeDb({"source_request": [request(url)]})
        verdicts = run(db, morgan_stanley)

        self.assertEqual(verdicts[0]["status"], "accepted")
        (board,) = db.store["source_registry"]
        self.assertEqual(
            (board["provider"], board["slug"]), ("eightfold", "morganstanley.eightfold.ai")
        )

    def test_une_plateforme_sur_un_domaine_maison_attend_une_verification_a_la_main(self) -> None:
        """N'importe qui peut monter un serveur qui imite l'API d'une plateforme : un domaine
        qui n'est pas celui du fournisseur n'entre jamais seul dans le catalogue de tous."""
        db = FakeDb({"source_request": [request(company="Millennium")]})
        verdicts = run(db, millennium_site)

        self.assertEqual(verdicts[0]["status"], "review")
        self.assertIn("à la main", db.store["source_request"][0]["reason"])
        self.assertNotIn("source_registry", db.store)
        self.assertNotIn("company_follow", db.store)
        # La page a été lue pour reconnaître la plateforme ; son API n'a pas été interrogée.
        self.assertFalse(any("/api/" in r.url.path for r in run.seen))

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

    def test_une_demande_en_verification_passe_quand_le_board_entre_au_registre(self) -> None:
        """Ben ajoute le board au fichier du registre : la demande en attente aboutit seule."""
        known = {"id": "reg-1", "provider": "eightfold", "slug": "campusjobs.mlp.com",
                 "company": "Millennium", "status": "active"}
        db = FakeDb({"source_request": [request(status="review", reason="à la main")],
                     "source_registry": [known]})
        verdicts = run(db, millennium_site)

        self.assertEqual(verdicts[0]["status"], "accepted")
        self.assertEqual(db.store["company_follow"], [{"user_id": ALICE, "registry_id": "reg-1"}])

    def test_plateforme_non_reconnue(self) -> None:
        def plain(req: httpx.Request) -> httpx.Response:
            return httpx.Response(200, text="<html><title>Jobs</title>rien ici</html>")

        db = FakeDb({"source_request": [request("https://careers.example.com/jobs")]})
        verdicts = run(db, plain)

        self.assertEqual(verdicts[0]["status"], "rejected")
        self.assertIn("Plateforme non reconnue", db.store["source_request"][0]["reason"])
        self.assertNotIn("source_registry", db.store)

    def test_une_source_sans_offre_n_entre_pas(self) -> None:
        def empty(req: httpx.Request) -> httpx.Response:
            return httpx.Response(200, json={"total": 0, "jobPostings": [], "facets": []})

        db = FakeDb({"source_request": [request(NVIDIA_JOB)]})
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
        # Le nom que donne la plateforme, pas celui qu'a saisi le compte.
        self.assertEqual((board["provider"], board["slug"], board["company"]),
                         ("greenhouse", "drweng", "DRW"))

    def test_vingt_demandes_au_plus_par_passe(self) -> None:
        pending = [request(f"https://careers.example.com/jobs/{i}", id=f"r{i}") for i in range(23)]
        db = FakeDb({"source_request": pending})
        verdicts = run(db, lambda req: httpx.Response(200, text="<html></html>"))
        self.assertEqual(len(verdicts), 20)
        self.assertEqual(sum(r["status"] == "pending" for r in db.store["source_request"]), 3)


class VendorHostedTests(unittest.TestCase):
    """Qui peut entrer au registre sans relecture : une source servie par le domaine du
    fournisseur. Liste blanche — une plateforme nouvelle est fermée tant qu'on ne l'y a pas mise."""

    def test_domaines_des_fournisseurs(self) -> None:
        for provider, host in (
            ("workday", "nvidia.wd5.myworkdayjobs.com"),
            ("oracle", "jpmc.fa.oraclecloud.com"),
            ("eightfold", "morganstanley.eightfold.ai"),
        ):
            self.assertTrue(jobs.vendor_hosted(provider, {"host": host}), provider)
        for provider in ("greenhouse", "lever", "ashby"):  # lus par l'API du fournisseur
            self.assertTrue(jobs.vendor_hosted(provider, {}), provider)

    def test_domaines_maison_et_plateformes_sans_domaine_fournisseur(self) -> None:
        for provider, host in (
            ("eightfold", "campusjobs.mlp.com"),
            ("avature", "careers.twosigma.com"),  # Avature sur le domaine de l'entreprise
            ("jibe", "careers.sig.com"),  # Jibe est toujours sur un domaine maison
            ("workday", "myworkdayjobs.com.evil.example"),
            # Sur le domaine de leur fournisseur, mais hors de la liste : le nom de l'entreprise
            # ne s'y lit pas proprement (« Bankofengland.tal.net ») — relecture à la main.
            ("talnet", "morganstanley.tal.net"),
            ("avature", "acme.avature.net"),
            ("amazon", "www.amazon.jobs"),
            ("inconnu", "example.com"),
        ):
            self.assertFalse(jobs.vendor_hosted(provider, {"host": host}), f"{provider} {host}")


class LegacyBoardTests(unittest.TestCase):
    """Les boards Greenhouse, Lever, Ashby se reconnaissent à leur adresse."""

    def test_un_board_lever_europeen_garde_sa_region(self) -> None:
        self.assertEqual(
            jobs._legacy("https://jobs.eu.lever.co/acme/abc-123/apply"),
            {"provider": "lever", "slug": "acme", "params": {"region": "eu"}},
        )
        self.assertEqual(
            jobs._legacy('<a href="https://jobs.lever.co/acme">Jobs</a> https://x.eu.example/'),
            {"provider": "lever", "slug": "acme", "params": {}},
        )

    def test_greenhouse_sous_ses_formes(self) -> None:
        for text in (
            "https://job-boards.greenhouse.io/drweng/jobs/1",
            "https://boards.eu.greenhouse.io/drweng",
            '<script src="https://boards.greenhouse.io/embed/job_board/js?for=drweng"></script>',
        ):
            self.assertEqual(jobs._legacy(text)["slug"], "drweng", text)
        self.assertIsNone(jobs._legacy("https://example.com/careers"))


class CompanyNameTests(unittest.TestCase):
    """Le nom d'une source ajoutée par un compte vient du fournisseur, jamais du compte."""

    def test_tire_du_locataire_ou_du_board(self) -> None:
        self.assertEqual(
            jobs.derived_company("workday", "nvidia/NVIDIAExternalCareerSite"), "Nvidia"
        )
        self.assertEqual(
            jobs.derived_company("eightfold", "morganstanley.eightfold.ai"), "Morganstanley"
        )
        self.assertEqual(jobs.derived_company("oracle", "jpmc/CX_1001"), "Jpmc")
        self.assertEqual(jobs.derived_company("lever", "spotify"), "Spotify")
        self.assertEqual(jobs.derived_company("ashby", "mistral.ai"), "Mistral.ai")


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

        self.assertEqual(report, {"inserted": 1, "updated": 1, "unchanged": 0, "paused": 0})
        by_slug = {row["slug"]: row for row in db.store["source_registry"]}
        self.assertEqual(by_slug["campusjobs.mlp.com"]["origin"], "audit")
        self.assertTrue(by_slug["campusjobs.mlp.com"]["all_titles"])
        # Une source demandée par un compte puis auditée : le fichier fait foi, elle repart.
        drw = by_slug["drweng"]
        self.assertEqual((drw["company"], drw["origin"], drw["status"]), ("DRW", "audit", "active"))
        self.assertEqual(by_slug["globex/Careers"]["company"], "Globex")
        self.assertEqual(jobs.sync_registry(db, rows=self.FILE)["unchanged"], 2)  # rejouable

    def test_une_ligne_retiree_ou_desactivee_du_fichier_sort_de_la_collecte(self) -> None:
        db = FakeDb({"source_registry": []})
        jobs.sync_registry(db, rows=self.FILE)
        report = jobs.sync_registry(db, rows=[{**self.FILE[0], "enabled": False}])

        self.assertEqual(report["paused"], 2)  # la ligne désactivée, et celle qui a disparu
        self.assertEqual({row["status"] for row in db.store["source_registry"]}, {"paused"})
        # Elle revient dans le fichier : elle repart.
        jobs.sync_registry(db, rows=self.FILE)
        self.assertEqual({row["status"] for row in db.store["source_registry"]}, {"active"})


class ReservedSourceSyncTests(unittest.TestCase):
    """`owner_only: true` dans le fichier : la source est réservée au propriétaire (106).
    La synchronisation ne fait que FERMER : le drapeau monte avec le fichier, il ne redescend
    jamais tout seul — rouvrir une source expose ses offres, c'est un acte explicite en base."""

    RESERVED = {"company": "Société Générale", "provider": "socgen",
                "slug": "careers.societegenerale.com", "owner_only": True}
    OPEN = {"company": "DRW", "provider": "greenhouse", "slug": "drweng"}

    @staticmethod
    def with_column(db: FakeDb) -> FakeDb:
        """Une base qui a la colonne (106 appliquée)."""
        for row in db.store["source_registry"]:
            row.setdefault("owner_only", False)
        return db

    def test_le_drapeau_du_fichier_entre_dans_la_table(self) -> None:
        db = FakeDb({"source_registry": []})
        jobs.sync_registry(db, rows=[self.RESERVED, self.OPEN])

        by_slug = {row["slug"]: row for row in db.store["source_registry"]}
        self.assertIs(by_slug["careers.societegenerale.com"]["owner_only"], True)
        self.assertEqual(jobs.sync_registry(db, rows=[self.RESERVED, self.OPEN])["unchanged"], 2)

    def test_une_source_eteinte_et_reservee_porte_son_drapeau_en_base(self) -> None:
        """L'état des trois sources de l'étape B : éteintes, mais déjà connues de la base
        comme réservées — rien ne dépend du jour où on les allume."""
        db = FakeDb({"source_registry": []})
        report = jobs.sync_registry(db, rows=[{**self.RESERVED, "enabled": False}])

        (row,) = db.store["source_registry"]
        self.assertEqual((row["status"], row["owner_only"]), ("paused", True))
        self.assertEqual(report["inserted"], 1)

    def test_eteindre_et_reserver_d_un_meme_geste(self) -> None:
        """Une source ouverte et collectée, que le fichier éteint ET réserve dans la même
        modification : ses offres déjà là doivent se fermer (la base le fait dès que le
        drapeau monte). Avant, la ligne éteinte était seulement mise en pause."""
        db = FakeDb({"source_registry": []})
        jobs.sync_registry(db, rows=[{**self.RESERVED, "owner_only": False}])
        self.with_column(db)

        jobs.sync_registry(db, rows=[{**self.RESERVED, "enabled": False}])
        (row,) = db.store["source_registry"]
        self.assertEqual((row["status"], row["owner_only"]), ("paused", True))

    def test_le_drapeau_ne_redescend_jamais_tout_seul(self) -> None:
        """Le fichier perd `owner_only: true` (faute de frappe, fusion ratée) ou la réserve a
        été posée en base, à la main : la synchronisation ne rouvre rien, elle le signale."""
        db = FakeDb({"source_registry": []})
        jobs.sync_registry(db, rows=[self.RESERVED])

        report = jobs.sync_registry(db, rows=[{**self.RESERVED, "owner_only": False}])
        (row,) = db.store["source_registry"]
        self.assertIs(row["owner_only"], True)
        self.assertEqual(report["reserved_in_base_only"], 1)

    def test_une_ligne_reservee_qui_sort_du_fichier_reste_reservee(self) -> None:
        db = FakeDb({"source_registry": []})
        jobs.sync_registry(db, rows=[self.RESERVED, self.OPEN])
        report = jobs.sync_registry(db, rows=[self.OPEN])

        by_slug = {row["slug"]: row for row in db.store["source_registry"]}
        reserved = by_slug["careers.societegenerale.com"]
        self.assertEqual((reserved["status"], reserved["owner_only"]), ("paused", True))
        self.assertEqual(report["paused"], 1)

    def test_base_sans_la_migration_106(self) -> None:
        """La table n'a pas la colonne : la synchronisation tient, n'écrit pas le drapeau,
        n'inscrit pas la source réservée — et le dit. (L'écriture du catalogue, elle, retient
        les offres d'une source réservée que la base ne confirme pas fermée.)"""
        db = FakeDb({"source_registry": [
            {"id": "reg-drw", "provider": "greenhouse", "slug": "drweng", "company": "DRW",
             "origin": "audit", "status": "active", "params": {}, "all_titles": False,
             "careers_url": None},
        ]})
        report = jobs.sync_registry(db, rows=[self.RESERVED, self.OPEN])

        self.assertEqual([row["slug"] for row in db.store["source_registry"]], ["drweng"])
        self.assertNotIn("owner_only", db.store["source_registry"][0])
        self.assertEqual(report["reserved_not_synced"], 1)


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

    def test_une_annonce_greenhouse_ou_lever_se_lit_par_l_api_du_fournisseur(self) -> None:
        def vendors(req: httpx.Request) -> httpx.Response | None:
            if req.url.host == "boards-api.greenhouse.io":
                assert req.url.path == "/v1/boards/janestreet/jobs/8589868002"
                return httpx.Response(
                    200, json=load_json("../greenhouse_janestreet_8589868002.json")
                )
            if req.url.host == "api.lever.co":
                assert req.url.path == "/v0/postings/spotify/abc-123"
                return httpx.Response(200, json={
                    "descriptionPlain": "Build the product.", "createdAt": 1_784_678_400_000,
                })
            return None

        db = FakeDb({"opportunity": [
            self.offer(id="g", url="https://job-boards.greenhouse.io/janestreet/jobs/8589868002?gh_src=x"),
            self.offer(id="l", url="https://jobs.lever.co/spotify/abc-123/apply"),
        ]})
        http, _ = replay(vendors)
        self.assertEqual(jobs.enrich_private_offers(db, http, [self.MLP]), 2)

        by_id = {row["id"]: row for row in db.store["opportunity"]}
        self.assertGreater(len(by_id["g"]["description"]), 500)
        self.assertEqual(by_id["l"]["description"], "Build the product.")
        self.assertEqual(by_id["l"]["posted_at"], "2026-07-22")

    def test_un_site_dont_le_texte_vient_de_la_liste(self) -> None:
        """D. E. Shaw, Amazon, Google, Jibe, Jane Street : l'annonce n'a pas de requête de
        détail, son texte est dans la liste. Elle y est retrouvée par son identifiant — une
        seule lecture de la liste par board et par passe."""
        from tests.test_boards_deshaw import DESHAW, deshaw_site

        # D. E. Shaw est réservée au propriétaire (106) : ce sont SES offres qu'on enrichit.
        base, mine = "https://www.deshaw.com/careers", {"added_by": FakeDb.kairo_user_id}
        db = FakeDb({"opportunity": [
            self.offer(id="a", url=f"{base}/quantitative-analyst-intern-new-york-summer-2027-5890",
                       **mine),
            self.offer(id="b", url=f"{base}/receptionist-singapore-6012", **mine),
            self.offer(id="gone", url=f"{base}/an-offer-no-longer-listed-4242", **mine),
        ]})
        http, seen = replay(deshaw_site)
        self.assertEqual(jobs.enrich_private_offers(db, http, [self.MLP, DESHAW]), 2)

        by_id = {row["id"]: row for row in db.store["opportunity"]}
        self.assertIn("seeks talented individuals", by_id["a"]["description"])
        self.assertTrue(by_id["b"]["description"])
        self.assertIsNone(by_id["gone"]["description"])
        self.assertEqual(len(seen), 1)

    def test_le_texte_d_une_source_reservee_ne_va_qu_au_proprietaire(self) -> None:
        """Société Générale réservée au propriétaire (reprise interdite) : son texte ne doit
        pas entrer dans l'offre qu'un AUTRE compte a ajoutée à la main. L'offre privée n'est
        pas protégée par le drapeau de la base (elle a un auteur) : c'est ici que ça se joue."""
        from tests.test_boards_socgen import _SITE, _STAGE, socgen_site

        reserved = BoardTarget("socgen", "Société Générale", "careers.societegenerale.com",
                               owner_only=True)
        db = FakeDb({"opportunity": [
            self.offer(id="alice", url=f"{_SITE}{_STAGE}"),
            self.offer(id="owner", url=f"{_SITE}{_STAGE}", added_by=FakeDb.kairo_user_id),
        ]})
        http, _ = replay(socgen_site)
        self.assertEqual(jobs.enrich_private_offers(db, http, [reserved]), 1)

        by_id = {row["id"]: row for row in db.store["opportunity"]}
        self.assertIsNone(by_id["alice"]["description"])
        self.assertIn("Vos missions au quotidien", by_id["owner"]["description"])

    def test_un_board_greenhouse_reserve_ne_s_enrichit_que_pour_le_proprietaire(self) -> None:
        """Greenhouse et Lever se lisent par l'API du fournisseur, sans passer par un
        connecteur : la réserve du board doit valoir là aussi."""
        def greenhouse(req: httpx.Request) -> httpx.Response | None:
            if req.url.host != "boards-api.greenhouse.io":
                return None
            return httpx.Response(200, json=load_json("../greenhouse_janestreet_8589868002.json"))

        url = "https://job-boards.greenhouse.io/janestreet/jobs/8589868002"
        reserved = BoardTarget("greenhouse", "Jane Street", "janestreet", owner_only=True)
        db = FakeDb({"opportunity": [
            self.offer(id="alice", url=url),
            self.offer(id="owner", url=url, added_by=FakeDb.kairo_user_id),
        ]})
        http, _ = replay(greenhouse)
        self.assertEqual(jobs.enrich_private_offers(db, http, [reserved]), 1)

        by_id = {row["id"]: row for row in db.store["opportunity"]}
        self.assertIsNone(by_id["alice"]["description"])
        self.assertGreater(len(by_id["owner"]["description"]), 500)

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
