"""Mémoire des annonces lues et écartées (migration 171, docs/SOURCES.md § 15).

Une liste qui ne donne pas le titre (sitemap de Meta) oblige à lire chaque annonce ; celle
qu'on écarte (poste confirmé) ne doit plus être relue au passage suivant. Seams : `core.collect`
(ce qui a été lu et écarté, plafond de lectures), le collecteur (un board qui exige la mémoire
n'est pas lu sans elle), le registre (relire la mémoire) et l'ingestion (l'écrire).
"""

from __future__ import annotations

import types
import unittest
from unittest import mock

from sources import registry
from sources.ats import ATSBoardsSource
from sources.base import RawOpportunity
from sources.boards import CONNECTORS
from sources.boards.core import BoardTarget, Stub, collect

TARGET = BoardTarget("meta", "Meta", "www.metacareers.com", tos_restricted=True,
                     params={"needs_memory": True, "max_reads": 2, "students_only": True})
# Le filtre de titres général garde « software engineer » : seul `students_only` écarte un poste
# confirmé qui le porte (« Staff Software Engineer »).
CONFIG = {"ats": {"include_title_terms": ["software engineer"]}}
TITLES = {"1": "Software Engineer Intern", "2": "Staff Software Engineer", "3": "Data Intern"}


def raw(stub: Stub) -> RawOpportunity:
    return RawOpportunity(
        title=TITLES[stub.id], company="Meta", location="London", remote=False, url=stub.url,
        description="…", salary_min=None, salary_max=None, currency=None,
        source=TARGET.source, posted_at=None, kind="job",
    )


def fake_connector(read: list[str]) -> types.SimpleNamespace:
    """Une liste sans titres ; chaque détail lu est noté dans `read`."""

    def listing(_http, _target):
        return [Stub(id=i, title="", location="", url=f"https://m.example/{i}") for i in TITLES]

    def detail(_http, _target, stub):
        read.append(stub.id)
        return raw(stub)

    return types.SimpleNamespace(PROVIDER="meta", listing=listing, detail=detail)


def students(title: str) -> bool:
    return "intern" in title.lower()


class CollectTests(unittest.TestCase):
    def test_une_annonce_lue_puis_ecartee_est_rendue_pour_memoire(self) -> None:
        read: list[str] = []
        dropped: list[str] = []
        kept = collect(fake_connector(read), None, TARGET, wanted=students, errors=[],
                       dropped=dropped)
        self.assertEqual([o.title for o in kept], ["Software Engineer Intern", "Data Intern"])
        self.assertEqual(dropped, ["https://m.example/2"])

    def test_une_annonce_connue_ou_ecartee_n_est_pas_relue(self) -> None:
        read: list[str] = []
        collect(fake_connector(read), None, TARGET, wanted=students, errors=[],
                known={"https://m.example/2"})
        self.assertEqual(read, ["1", "3"])

    def test_un_plafond_de_lectures_par_passe(self) -> None:
        read: list[str] = []
        collect(fake_connector(read), None, TARGET, wanted=students, errors=[], max_reads=2)
        self.assertEqual(read, ["1", "2"])


class CollectorTests(unittest.TestCase):
    def test_sans_memoire_un_board_qui_l_exige_n_est_pas_lu(self) -> None:
        source = ATSBoardsSource(CONFIG, targets=[TARGET], memory=False)
        with mock.patch.dict(CONNECTORS, {"meta": fake_connector([])}):
            self.assertEqual(source.fetch(), [])
        self.assertIn("mémoire des annonces lues", source.errors[0])

    def test_avec_memoire_le_plafond_du_registre_s_applique(self) -> None:
        read: list[str] = []
        source = ATSBoardsSource(CONFIG, targets=[TARGET], memory=True)
        with mock.patch.dict(CONNECTORS, {"meta": fake_connector(read)}):
            offers = source.fetch()
        self.assertEqual(read, ["1", "2"])  # `max_reads: 2`
        self.assertEqual([o.title for o in offers], ["Software Engineer Intern"])
        self.assertEqual(source.dropped, {TARGET.source: ["https://m.example/2"]})


class _Table:
    def __init__(self, rows: list[dict] | None = None, error: Exception | None = None) -> None:
        self.rows, self.error = rows or [], error

    def __getattr__(self, _name):
        return lambda *args, **kwargs: self

    def execute(self):
        if self.error:
            raise self.error
        return types.SimpleNamespace(data=self.rows)


class _Client:
    def __init__(self, table: _Table) -> None:
        self._table = table

    def table(self, name: str) -> _Table:
        assert name == "source_seen"
        return self._table


class RegistryMemoryTests(unittest.TestCase):
    def test_la_memoire_se_relit(self) -> None:
        client = _Client(_Table([{"url": "https://m.example/2"}]))
        self.assertEqual(registry.seen_urls(client), {"https://m.example/2"})

    def test_table_absente_pas_de_memoire(self) -> None:
        client = _Client(_Table(error=RuntimeError("relation source_seen does not exist")))
        self.assertIsNone(registry.seen_urls(client))
        self.assertIsNone(registry.seen_urls(None))


class _Writes:
    def __init__(self, fail: bool = False) -> None:
        self.fail, self.calls = fail, []

    def table(self, name: str):
        assert name == "source_seen"
        return self

    def upsert(self, rows, on_conflict=None, **_options):
        self.calls.append((rows, on_conflict))
        return self

    def execute(self):
        if self.fail:
            raise RuntimeError("relation source_seen does not exist")
        return self


class RememberTests(unittest.TestCase):
    """L'ingestion retient ce que le scan a lu et écarté (registry_jobs.remember)."""

    def test_par_source_une_ligne_par_adresse(self) -> None:
        import registry_jobs

        writes = _Writes()
        count = registry_jobs.remember(
            writes, {"ats:meta:www.metacareers.com": ["https://m.example/2", "https://m.example/2"]}
        )
        self.assertEqual(count, 1)
        rows, conflict = writes.calls[0]
        self.assertEqual(conflict, "source,url")
        self.assertEqual([(r["source"], r["url"]) for r in rows],
                         [("ats:meta:www.metacareers.com", "https://m.example/2")])

    def test_table_absente_le_run_continue(self) -> None:
        import registry_jobs

        self.assertEqual(registry_jobs.remember(_Writes(fail=True), {"s": ["u"]}), 0)
        self.assertEqual(registry_jobs.remember(_Writes(), {}), 0)


if __name__ == "__main__":
    unittest.main()
