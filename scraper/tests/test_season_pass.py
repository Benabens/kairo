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
                # 20/10 : firmes de tête ajoutées au registre (docs/couverture/RAPPORT.md).
                ("greenhouse", "fiveringsllc"),
                ("greenhouse", "akunacapital"),
                ("greenhouse", "radixuniversity"),
                # 26/10 : le board campus de Chicago Trading Company (docs/SOURCES.md § 16).
                ("greenhouse", "chicagotradingcampus"),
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


# La passe planifiée tourne sur Railway (`cron.py season`, docs/CRONS.md) ; season.yml
# n'est plus qu'un secours manuel. Ses règles sont tenues par tests/test_cron.py : l'ordre des
# étapes, « rien de nouveau → ni notation ni ingestion, mais l'alerte », l'horaire (08:23 →
# 20:23 UTC, toutes les 3 h) et « jamais en même temps que le scan » (les délais des passes).
class SeasonWorkflowTests(unittest.TestCase):
    def setUp(self) -> None:
        self.season = yaml.safe_load((WORKFLOWS / "season.yml").read_text(encoding="utf-8"))
        self.scan = yaml.safe_load((WORKFLOWS / "scrape.yml").read_text(encoding="utf-8"))
        self.job = self.season["jobs"]["season"]

    def test_le_secours_manuel_joue_la_passe_de_cron_py(self) -> None:
        self.assertNotIn("schedule", self.season[True])  # `on:` → True en YAML
        runs = [step.get("run", "") for step in self.job["steps"]]
        self.assertTrue(any("cron.py season" in text for text in runs))

    def test_les_secrets_du_scan_sont_transmis(self) -> None:
        env = self.job["env"]
        for name in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "RESEND_API_KEY",
                     "KAIRO_ALERT_FROM", "KAIRO_APP_URL", "ALLOWED_EMAIL"):
            self.assertEqual(env[name], self.scan["jobs"]["scrape"]["env"][name], name)


if __name__ == "__main__":
    unittest.main()
