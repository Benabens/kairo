"""La passe « saison » : les pages carrières marquées au registre, relues dans la journée —
les listes, puis seulement ce que le catalogue ne tient pas encore."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import yaml

import alerts
import run
from dedupe import offer_hash
from sources import registry
from sources.base import RawOpportunity

WORKFLOWS = Path(__file__).resolve().parents[2] / ".github" / "workflows"


def posting(n: int, source: str = "ats:greenhouse:acme", **more) -> RawOpportunity:
    fields = {
        "title": f"Quantitative Trader Intern {n}",
        "company": "Acme",
        "location": "Amsterdam",
        "remote": False,
        "url": f"https://boards.greenhouse.io/acme/jobs/{4000 + n}",
        "description": "…",
        "salary_min": None,
        "salary_max": None,
        "currency": None,
        "source": source,
        "posted_at": None,
        "kind": "internship",
        **more,
    }
    return RawOpportunity(**fields)


def upsert_key(offer: RawOpportunity) -> str:
    return offer_hash(offer.title, offer.company, offer.location, offer.source, offer.url)


class SeasonBoardsTests(unittest.TestCase):
    def test_les_pages_marquees_saison(self) -> None:
        """Décision de Ben du 13/10 : savoir le jour même quand un stage quant s'ouvre."""
        season = {(t.provider, t.slug) for t in registry.load_file() if t.season}
        self.assertEqual(
            season,
            {
                ("janestreet", "open-roles"),
                ("greenhouse", "wehrtyou"),  # Hudson River Trading
                ("greenhouse", "optiverus"),
                ("greenhouse", "imc"),
                ("greenhouse", "jumptrading"),
                ("greenhouse", "drweng"),
                ("eightfold", "campusjobs.mlp.com"),  # Millennium, site campus
                ("jibe", "careers.sig.com"),  # Susquehanna
            },
        )

    def test_une_ligne_eteinte_n_est_jamais_de_saison(self) -> None:
        rows = [
            {"company": "Two Sigma", "provider": "avature", "slug": "careers.twosigma.com",
             "enabled": False, "season": True},
            {"company": "DRW", "provider": "greenhouse", "slug": "drweng", "season": True},
            {"company": "Stripe", "provider": "greenhouse", "slug": "stripe"},
        ]
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "registry.yaml"
            path.write_text(yaml.safe_dump({"sources": rows}), encoding="utf-8")
            targets = registry.load_file(path)
        self.assertEqual([t.slug for t in targets if t.season], ["drweng"])


class OnlyNewTests(unittest.TestCase):
    def test_ce_que_le_catalogue_tient_deja_ne_repart_pas(self) -> None:
        """Connue par son adresse, ou par son empreinte d'upsert (même annonce, adresse
        écrite autrement) : ce n'est pas une nouvelle."""
        by_url, by_hash, new = posting(1), posting(2), posting(3)
        moved = posting(2, url="https://job-boards.greenhouse.io/acme/jobs/4002")
        known = registry.Known(
            urls=frozenset({by_url.url}), hashes=frozenset({upsert_key(by_hash)})
        )
        self.assertEqual(upsert_key(moved), upsert_key(by_hash))
        self.assertEqual(run.only_new([by_url, moved, new], known), [new])

    def test_ce_que_le_catalogue_tient_de_ces_sources(self) -> None:
        asked: list[str] = []

        class Table:
            def select(self, *_a):
                return self

            def eq(self, column, value):
                asked.append(f"{column}={value}")
                self.source = value
                return self

            def is_(self, column, value):
                asked.append(f"{column} is {value}")
                return self

            def order(self, *_a):
                return self

            def range(self, start, _end):
                self.start = start
                return self

            def execute(self):
                rows = {
                    "ats:greenhouse:acme": [{"url": "https://a/1", "dedupe_hash": "h1"}],
                    "ats:jibe:careers.sig.com": [{"url": "https://s/9", "dedupe_hash": "h9"}],
                }
                return SimpleNamespace(data=rows.get(self.source, []) if self.start == 0 else [])

        client = SimpleNamespace(table=lambda _name: Table())
        known = registry.known_postings(client, ["ats:greenhouse:acme", "ats:jibe:careers.sig.com"])
        self.assertEqual(known.urls, {"https://a/1", "https://s/9"})
        self.assertEqual(known.hashes, {"h1", "h9"})
        # L'offre qu'un compte a ajoutée à la main n'est pas « au catalogue » : elle ne compte pas.
        self.assertEqual(
            asked,
            ["source=ats:greenhouse:acme", "added_by is null",
             "source=ats:jibe:careers.sig.com", "added_by is null"],
        )

    def test_sans_base_tout_est_nouveau(self) -> None:
        """Une lecture ratée ne perd rien : la passe écrit tout, comme un scan."""
        self.assertEqual(registry.known_postings(None, ["ats:greenhouse:acme"]), registry.Known())

    def test_une_passe_ou_aucune_page_ne_repond_est_un_echec(self) -> None:
        """Une veille qui ne lit plus rien doit se voir : la passe échoue, elle ne dit pas
        « rien de nouveau ». Une page en panne parmi d'autres : la passe continue."""
        ok, down = {"kept": 3, "listed": 40}, {"kept": 0, "error": "ConnectError: …"}
        self.assertTrue(run.all_down({"ats:a:1": down, "ats:b:2": down}))
        self.assertFalse(run.all_down({"ats:a:1": down, "ats:b:2": ok}))
        self.assertFalse(run.all_down({}))  # aucune page marquée : rien à lire, pas une panne

    def test_le_nombre_de_nouvelles_est_dit_au_workflow(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder) / "out"
            with mock.patch.dict(os.environ, {"GITHUB_OUTPUT": str(out)}):
                run.tell_workflow("new", 3)
            self.assertEqual(out.read_text(encoding="utf-8"), "new=3\n")


class SameDayAlertTests(unittest.TestCase):
    def test_dans_la_journee_seul_le_compte_du_scan_est_ecrit_s_il_l_a_demande(self) -> None:
        """Les autres comptes ont demandé un e-mail PAR JOUR : il part au scan quotidien."""
        accounts = [("a", 75), ("me", 80), ("b", 70)]
        self.assertEqual(alerts.same_day(accounts, "me"), [("me", 80)])
        self.assertEqual(alerts.same_day([("a", 75)], "me"), [])
        self.assertEqual(alerts.same_day(accounts, None), [])


class SameDayJournalTests(unittest.TestCase):
    """Le compte d'une passe de la journée ne s'écrit que dans le run d'une passe saison :
    celui du scan quotidien garde ses propres nombres."""

    def journal(self, **options) -> list[tuple[str, object]]:
        filters: list[tuple[str, object]] = []

        class Query:
            def select(self, *_a):
                return self

            def gte(self, *_a):
                return self

            def eq(self, column, value):
                filters.append((column, value))
                return self

            def order(self, *_a, **_k):
                return self

            def limit(self, *_a):
                return self

            def update(self, _fields):
                return self

            def execute(self):
                return SimpleNamespace(data=[{"id": "run-1", "errors": []}])

        client = SimpleNamespace(table=lambda _name: Query())
        alerts._journal(client, 2, [], alerts.datetime.now(alerts.UTC), **options)
        return filters

    def test_la_passe_de_la_journee_ne_touche_que_son_run(self) -> None:
        self.assertIn(("source_metrics->>scope", "season"), self.journal(season=True))

    def test_le_scan_ecrit_dans_le_sien_comme_avant(self) -> None:
        self.assertNotIn("source_metrics->>scope", [column for column, _ in self.journal()])


class SeasonWorkflowTests(unittest.TestCase):
    def setUp(self) -> None:
        self.season = yaml.safe_load((WORKFLOWS / "season.yml").read_text(encoding="utf-8"))
        self.scan = yaml.safe_load((WORKFLOWS / "scrape.yml").read_text(encoding="utf-8"))
        self.job = self.season["jobs"]["season"]
        self.steps = [step.get("run", "") for step in self.job["steps"]]

    def step(self, needle: str) -> dict:
        return next(s for s in self.job["steps"] if needle in s.get("run", ""))

    def position(self, needle: str) -> int:
        return next(i for i, text in enumerate(self.steps) if needle in text)

    def test_toutes_les_trois_heures_en_journee_hors_des_heures_pleines(self) -> None:
        """Cinq passes, de 08 h à 20 h UTC, jamais à la minute 0 : c'est là que le cron de
        GitHub prend le plus de retard (le scan de 06:00 part souvent six heures après)."""
        crons = [entry["cron"] for entry in self.season[True]["schedule"]]  # `on:` → True en YAML
        self.assertEqual(crons, ["23 8,11,14,17,20 * * *"])

    def test_jamais_en_meme_temps_que_le_scan(self) -> None:
        """Deux passes en parallèle doubleraient le débit vers un même site. La passe saison se
        saute quand le scan tourne ou attend ; le scan attend la fin d'une passe saison. Pas de
        groupe commun : une passe en attente y ferait ANNULER un scan en attente."""
        self.assertNotEqual(self.season["concurrency"]["group"], self.scan["concurrency"]["group"])
        gate = next(s for s in self.job["steps"] if s.get("id") == "gate")
        self.assertIn("--workflow scrape.yml", gate["run"])
        # Elle passe avant le checkout : le dossier `scraper` (répertoire par défaut des
        # étapes) n'existe pas encore, elle doit nommer le sien.
        self.assertIs(self.job["steps"][0], gate)
        self.assertIn("github.workspace", gate["working-directory"])
        guarded = [s for s in self.job["steps"] if "uv run python" in s.get("run", "")]
        self.assertTrue(guarded)
        for step in guarded:
            self.assertIn("steps.gate.outputs.busy == '0'", step["if"], step["name"])
        scan_steps = self.scan["jobs"]["scrape"]["steps"]
        runs = [step.get("run", "") for step in scan_steps]
        wait = next(i for i, text in enumerate(runs) if "--workflow season.yml" in text)
        first_site = next(i for i, text in enumerate(runs) if "registry_jobs.py" in text)
        self.assertLess(wait, first_site)
        self.assertTrue(scan_steps[wait].get("continue-on-error"))
        for workflow in (self.season, self.scan):
            self.assertEqual(workflow["permissions"], {"contents": "read", "actions": "read"})

    def test_l_ordre_des_etapes(self) -> None:
        order = [
            self.position("run.py --only season"),
            self.position("score.py --backend none"),
            self.position("ingest.py"),
            self.position("rerank.py"),
            self.position("alerts.py --scan-account-only"),
        ]
        self.assertEqual(order, sorted(order))

    def test_rien_n_est_ecrit_quand_rien_n_est_nouveau(self) -> None:
        for needle in ("score.py", "ingest.py"):
            self.assertIn("steps.collect.outputs.new != '0'", self.step(needle)["if"], needle)
        # L'alerte part à chaque passe : c'est elle qui annonce ce qui a été noté depuis.
        self.assertNotIn("outputs.new", self.step("alerts.py").get("if", ""))

    def test_les_secrets_du_scan_sont_transmis(self) -> None:
        env = self.job["env"]
        for name in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "RESEND_API_KEY",
                     "KAIRO_ALERT_FROM", "KAIRO_APP_URL", "ALLOWED_EMAIL"):
            self.assertEqual(env[name], self.scan["jobs"]["scrape"]["env"][name], name)


if __name__ == "__main__":
    unittest.main()
