"""Faux client Supabase (PostgREST) pour les tests du worker et du routage — en mémoire.

`update(...).eq(...).execute().data` renvoie les lignes RÉELLEMENT modifiées (comme
PostgREST avec `return=representation`) : c'est ce qui permet de tester la réclamation
atomique d'un job (`UPDATE … WHERE status IN ('queued','waiting')` → 0 ligne = déjà pris)."""

from __future__ import annotations

from unittest import mock

OWNER = "owner@example.com"


class _FakeTable:
    def __init__(self, store: dict, name: str) -> None:
        self.store, self.name, self._filters, self._update = store, name, [], None

    def select(self, *_a, **_k):
        return self

    def eq(self, col, val):
        self._filters.append((col, val))
        return self

    def in_(self, col, vals):
        self._filters.append((col, tuple(vals)))
        return self

    def gte(self, col, val):
        self._filters.append((col + ">=", val))
        return self

    def lte(self, *_a):
        return self

    def order(self, *_a, **_k):
        return self

    def limit(self, *_a):
        return self

    def insert(self, row):
        self.store.setdefault(self.name, []).append(row)
        self._inserted = True
        return self

    def update(self, fields):
        self._update = fields
        return self

    def _matches(self, r: dict) -> bool:
        for c, v in self._filters:
            if c.endswith(">="):
                if not str(r.get(c[:-2], "")) >= str(v):
                    return False
            elif isinstance(v, tuple):
                if r.get(c) not in v:
                    return False
            elif r.get(c) != v:
                return False
        return True

    def execute(self):
        rows = self.store.get(self.name, [])
        if self._update is not None:
            touched = [r for r in rows if self._matches(r)]
            for r in touched:
                r.update(self._update)
            return mock.Mock(data=touched)
        return mock.Mock(data=[r for r in rows if self._matches(r)])


class FakeDb:
    def __init__(self, store: dict | None = None) -> None:
        self.store = store or {}

    def table(self, name):
        return _FakeTable(self.store, name)
