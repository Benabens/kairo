"""Faux client Supabase (PostgREST) pour les tests du worker et du routage — en mémoire.

`update(...).eq(...).execute().data` renvoie les lignes RÉELLEMENT modifiées (comme
PostgREST avec `return=representation`) : c'est ce qui permet de tester la réclamation
atomique d'un job (`UPDATE … WHERE status IN ('queued','waiting')` → 0 ligne = déjà pris)."""

from __future__ import annotations

from unittest import mock

OWNER = "owner@example.com"


class _FakeTable:
    def __init__(self, store: dict, name: str, missing: set[str] | None = None) -> None:
        self.store, self.name, self._filters, self._update = store, name, [], None
        self._missing = missing or set()

    def select(self, *_a, **_k):
        return self

    def eq(self, col, val):
        self._filters.append((col, val))
        return self

    def in_(self, col, vals):
        self._filters.append((col, tuple(vals)))
        return self

    def neq(self, col, val):
        self._filters.append((col + "!=", val))
        return self

    def ilike(self, col, val):
        self._filters.append((col + "~", str(val).lower()))
        return self

    def gte(self, col, val):
        self._filters.append((col + ">=", val))
        return self

    def lte(self, col, val):
        self._filters.append((col + "<=", val))
        return self

    def is_(self, col, val):
        """`col IS NULL` (val = "null") ; `col` peut être une clé jsonb (« payload->>again »)."""
        self._filters.append((col + " is", val))
        return self

    @property
    def not_(self):
        """`.not_.in_(col, vals)` : col NOT IN vals ; `.not_.is_(col, "null")` : col IS NOT NULL."""
        table = self

        class _Not:
            def in_(self, col, vals):
                table._filters.append((col + " not in", tuple(vals)))
                return table

            def is_(self, col, val):
                table._filters.append((col + " is not", val))
                return table

        return _Not()

    def or_(self, *_a):
        return self  # visibilité (catalogue / offres privées) : prouvée en SQL, pas ici

    def order(self, *_a, **_k):
        return self

    def limit(self, n, *_a):
        self._limit = int(n)
        return self

    def range(self, start, end):
        self._range = (start, end)
        return self

    def insert(self, row):
        """Une ligne, ou une liste de lignes (comme PostgREST)."""
        rows = self.store.setdefault(self.name, [])
        rows.extend(row if isinstance(row, list) else [row])
        self._inserted = True
        return self

    def upsert(self, row, on_conflict: str = "id", **_options):  # `returning=` : idem
        """Remplace la ligne de même clé (`on_conflict`), sinon l'ajoute."""
        rows = self.store.setdefault(self.name, [])
        for new in row if isinstance(row, list) else [row]:
            same = [r for r in rows if r.get(on_conflict) == new.get(on_conflict)]
            if same:
                same[0].update(new)
            else:
                rows.append(dict(new))
        self._inserted = True
        return self

    def update(self, fields, **_options):  # `returning=` : sans effet en mémoire
        self._update = fields
        return self

    def delete(self):
        self._delete = True
        return self

    def _matches(self, r: dict) -> bool:
        for c, v in self._filters:
            if c.endswith(" not in"):
                if r.get(c[:-7]) in v:
                    return False
            elif c.endswith(" is not"):
                if (r.get(c[:-7]) is None) == (v == "null"):
                    return False
            elif c.endswith(" is"):
                base, _, key = c[:-3].partition("->>")
                value = (r.get(base) or {}).get(key) if key else r.get(base)
                if (value is None) != (v == "null"):
                    return False
            elif c.endswith(">="):
                if not str(r.get(c[:-2], "")) >= str(v):
                    return False
            elif c.endswith("<="):
                if not str(r.get(c[:-2], "")) <= str(v):
                    return False
            elif c.endswith("!="):
                if r.get(c[:-2]) == v:
                    return False
            elif c.endswith("~"):
                if str(r.get(c[:-1], "")).lower() != v:
                    return False
            elif isinstance(v, tuple):
                if r.get(c) not in v:
                    return False
            elif r.get(c) != v:
                return False
        return True

    def execute(self):
        rows = self.store.get(self.name, [])
        if getattr(self, "_delete", False):
            gone = [r for r in rows if self._matches(r)]
            self.store[self.name] = [r for r in rows if not self._matches(r)]
            return mock.Mock(data=gone)
        if self._update is not None:
            for col in self._missing & set(self._update):
                raise RuntimeError(
                    f"PGRST204: Could not find the '{col}' column of '{self.name}' "
                    "in the schema cache"
                )
            touched = [r for r in rows if self._matches(r)]
            for r in touched:
                r.update(self._update)
            return mock.Mock(data=touched)
        found = [r for r in rows if self._matches(r)]
        start, end = getattr(self, "_range", (0, len(found)))
        return mock.Mock(data=found[start : end + 1][: getattr(self, "_limit", None)])


class FakeDb:
    # Le compte pour lequel le client agit (posé par db.get_client en vrai) : le propriétaire.
    kairo_user_id = "user-owner"
    kairo_is_owner = True

    def __init__(self, store: dict | None = None, *, missing_columns: set[str] | None = None):
        self.store = store or {}
        # Colonnes absentes du schéma (migration non appliquée) : PostgREST refuse l'écriture.
        self.missing_columns = missing_columns or set()

    def table(self, name):
        return _FakeTable(self.store, name, self.missing_columns)

    def rpc(self, name, params=None):
        """Une RPC posée par le test (`db.rpcs[name] = fonction`) ; toute autre est absente de
        cette base, comme une migration non appliquée — l'appelant prend alors son repli."""
        handler = getattr(self, "rpcs", {}).get(name)
        if handler is None and name == "kairo_owner_id":
            # Le propriétaire que dit la base (migration 030) : le compte de ce client.
            return mock.Mock(execute=lambda: mock.Mock(data=self.kairo_user_id))
        if handler is None:
            raise RuntimeError(f"PGRST202: Could not find the function public.{name}")
        return mock.Mock(execute=lambda: mock.Mock(data=handler(params or {})))
