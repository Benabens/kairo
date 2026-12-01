"""L'ingestion écrit les faits de l'annonce dans le catalogue et la lecture (note, raison,
verdict des règles) pour le compte du client — jamais l'un pour l'autre (docs/TENANCY.md).

Le faux client ci-dessous tient les deux tables et la vue `my_opportunity` (le catalogue
+ la lecture du compte du client), comme PostgREST les expose.
"""

from __future__ import annotations

import hashlib
import itertools
import re
import unittest
from types import SimpleNamespace

import db
import personal

BEN = "ben"
ALICE = "alice"


def _md5(text: str | None) -> str | None:
    return hashlib.md5(text.encode()).hexdigest() if text is not None else None


class _Query:
    def __init__(self, base: FakeBase, table: str) -> None:
        self.base, self.table = base, table
        self.filters: list = []
        self.payload = None
        self.key = ""

    def select(self, cols: str) -> _Query:
        self.cols = cols
        self.base.selects.append((self.table, cols))
        return self

    def in_(self, col: str, vals: list) -> _Query:
        self.filters.append(lambda r: r.get(col) in vals)
        return self

    def is_(self, col: str, _null: str) -> _Query:
        self.filters.append(lambda r: r.get(col) is None)
        return self

    def upsert(self, payload, on_conflict: str = "", **_options) -> _Query:
        self.payload = payload if isinstance(payload, list) else [payload]
        self.key = on_conflict
        return self

    def execute(self) -> SimpleNamespace:
        self.base.calls.append((self.table, "write" if self.payload else "read"))
        if self.payload is None and self.table == "opportunity":
            # Le texte d'une offre du catalogue, ou son empreinte (colonne calculée, 233).
            if "description_md5" in self.cols and self.base.md5_error:
                raise RuntimeError(self.base.md5_error)
            if "description_md5" in self.cols and not self.base.has_md5:
                raise RuntimeError("42703: column opportunity.description_md5 does not exist")
            rows = [o for o in self.base.offers if all(f(o) for f in self.filters)]
            if "description_md5" in self.cols:
                return SimpleNamespace(
                    data=[
                        {"id": o["id"], "description_md5": _md5(o.get("description"))} for o in rows
                    ]
                )
            return SimpleNamespace(
                data=[{"id": o["id"], "description": o.get("description")} for o in rows]
            )
        if self.payload is None:
            assert self.table == personal.VIEW, self.table
            return SimpleNamespace(
                data=[r for r in self.base.view() if all(f(r) for f in self.filters)]
            )
        keys = {tuple(sorted(row)) for row in self.payload}
        assert len(keys) == 1, f"lot aux colonnes non uniformes : {keys}"
        self.base.payloads.append((self.table, [dict(row) for row in self.payload]))
        return SimpleNamespace(
            data=[self.base.upsert(self.table, row, self.key) for row in self.payload]
        )


class FakeBase:
    """`opportunity`, `opportunity_user` et la vue qui les joint pour UN compte."""

    def __init__(self, acting_for: str | None = BEN) -> None:
        self.kairo_user_id = acting_for
        self.offers: list[dict] = []
        self.readings: list[dict] = []
        self.calls: list[tuple[str, str]] = []
        self.selects: list[tuple[str, str]] = []
        self.payloads: list[list[dict]] = []
        self.has_md5 = True  # migration 233 appliquée
        self.md5_error: str | None = None  # panne passagère de la lecture des empreintes
        self._ids = (f"id-{n}" for n in itertools.count(1))

    def table(self, name: str) -> _Query:
        return _Query(self, name)

    def rpc(self, name: str, params: dict) -> SimpleNamespace:
        """Par défaut une base SANS la migration 105 : PostgREST ne connaît pas la fonction."""

        def missing() -> None:
            raise RuntimeError(f"PGRST202: Could not find the function public.{name}")

        return SimpleNamespace(execute=missing)

    def view(self) -> list[dict]:
        mine = {r["opportunity_id"]: r for r in self.readings if r["user_id"] == self.kairo_user_id}
        blank = {c: None for c in personal.PERSONAL_COLUMNS} | {"rule_flags": []}
        return [
            {**blank, **o, **{k: v for k, v in mine.get(o["id"], {}).items() if k in blank}}
            for o in self.offers
        ]

    def upsert(self, table: str, row: dict, key: str) -> dict:
        if table == "opportunity":
            assert not set(row) & set(personal.PERSONAL_COLUMNS), (
                f"lecture écrite au catalogue : {row}"
            )
            url_owner = next(
                (
                    o
                    for o in self.offers
                    if row.get("url") and o.get("url") == row["url"] and o.get("added_by") is None
                ),
                None,
            )
            found = next((o for o in self.offers if o.get(key) == row.get(key)), None)
            if url_owner is not None and url_owner is not found:
                raise RuntimeError(
                    'duplicate key value violates unique constraint "opportunity_catalog_url_key"'
                )
            if found is None:
                found = {"id": next(self._ids), "added_by": None}
                self.offers.append(found)
            found.update(row)
            return found
        assert table == personal.TABLE, table
        assert key == "user_id,opportunity_id"
        found = next(
            (
                r
                for r in self.readings
                if (r["user_id"], r["opportunity_id"]) == (row["user_id"], row["opportunity_id"])
            ),
            None,
        )
        if found is None:
            found = {}
            self.readings.append(found)
        found.update(row)
        return found

    def reading(self, title: str, user: str = BEN) -> dict | None:
        offer = next(o for o in self.offers if o["title"] == title)
        return next(
            (
                r
                for r in self.readings
                if (r["user_id"], r["opportunity_id"]) == (user, offer["id"])
            ),
            None,
        )

    def writes(self) -> list[str]:
        return [table for table, kind in self.calls if kind == "write"]


def offer(title: str, **over) -> dict:
    """Une ligne telle que la produit `ingest.to_payload` (faits + lecture mêlés)."""
    return {
        "dedupe_hash": f"h-{title}",
        "space": "internship",
        "kind": "internship",
        "title": title,
        "company": "Acme",
        "location": "Paris",
        "remote": False,
        "url": f"https://x/{title}",
        "description": "desc",
        "salary_min": None,
        "salary_max": None,
        "currency": None,
        "source": "test",
        "posted_at": None,
        "deadline": None,
        "starts_at": None,
        "ends_at": None,
        "score": 80,
        "score_reason": "bon profil",
        "score_version": "v1",
        "rule_action": "keep",
        "rule_flags": [],
        **over,
    }


class UpsertSplitsFactsAndReadingTests(unittest.TestCase):
    def test_a_new_offer_goes_to_the_catalogue_and_its_note_to_the_acting_account(self) -> None:
        base = FakeBase(BEN)
        report = db.upsert_opportunities(base, [offer("A")])
        self.assertEqual(
            (report.inserted, report.updated, report.unchanged, report.errors), (1, 0, 0, [])
        )
        self.assertEqual(base.offers[0]["title"], "A")
        self.assertNotIn("score", base.offers[0])
        self.assertEqual(
            {k: base.reading("A")[k] for k in ("user_id", "score", "score_reason", "rule_action")},
            {"user_id": BEN, "score": 80, "score_reason": "bon profil", "rule_action": "keep"},
        )

    def test_running_again_writes_nothing(self) -> None:
        base = FakeBase(BEN)
        db.upsert_opportunities(base, [offer("A")])
        base.calls.clear()
        report = db.upsert_opportunities(base, [offer("A")])
        self.assertEqual((report.inserted, report.updated, report.unchanged), (0, 0, 1))
        self.assertEqual(base.writes(), [])

    def test_a_new_note_alone_leaves_the_catalogue_untouched(self) -> None:
        base = FakeBase(BEN)
        db.upsert_opportunities(base, [offer("A")])
        base.calls.clear()
        report = db.upsert_opportunities(base, [offer("A", score=91, score_reason="renotée")])
        self.assertEqual(report.updated, 1)
        self.assertEqual(base.writes(), [personal.TABLE])
        self.assertEqual(base.reading("A")["score"], 91)

    def test_a_changed_fact_alone_leaves_the_note_untouched(self) -> None:
        base = FakeBase(BEN)
        db.upsert_opportunities(base, [offer("A")])
        base.calls.clear()
        db.upsert_opportunities(base, [offer("A", description="nouvelle description")])
        self.assertEqual(base.writes(), ["opportunity"])
        self.assertEqual(base.offers[0]["description"], "nouvelle description")

    def test_a_run_without_llm_never_degrades_an_existing_note(self) -> None:
        base = FakeBase(BEN)
        db.upsert_opportunities(base, [offer("A")])
        db.upsert_opportunities(
            base, [offer("A", score=None, score_reason=None, score_version=None)]
        )
        self.assertEqual(
            (base.reading("A")["score"], base.reading("A")["score_reason"]), (80, "bon profil")
        )

    def test_the_same_url_under_a_new_title_updates_the_same_offer(self) -> None:
        base = FakeBase(BEN)
        db.upsert_opportunities(base, [offer("A")])
        report = db.upsert_opportunities(base, [offer("A reformulée", url="https://x/A", score=85)])
        self.assertEqual((report.inserted, report.updated, report.errors), (0, 1, []))
        self.assertEqual([o["title"] for o in base.offers], ["A reformulée"])
        self.assertEqual(base.reading("A reformulée")["score"], 85)

    def test_each_account_keeps_its_own_note_on_the_shared_offer(self) -> None:
        base = FakeBase(BEN)
        db.upsert_opportunities(base, [offer("A", score=92)])
        base.kairo_user_id = ALICE  # un worker qui note pour un autre compte
        db.upsert_opportunities(base, [offer("A", score=41, score_reason="hors profil")])
        self.assertEqual(len(base.offers), 1)
        self.assertEqual(
            (base.reading("A", BEN)["score"], base.reading("A", ALICE)["score"]), (92, 41)
        )

    def test_the_private_offer_of_an_account_is_never_matched_nor_overwritten(self) -> None:
        base = FakeBase(BEN)
        base.offers.append(
            {
                "id": "private",
                "added_by": ALICE,
                "dedupe_hash": "manual:alice:h",
                "url": "https://x/A",
                "title": "Ajout d'Alice",
                "description": "à elle",
            }
        )
        report = db.upsert_opportunities(base, [offer("A")])
        self.assertEqual(report.inserted, 1)
        self.assertEqual(
            next(o for o in base.offers if o["id"] == "private")["title"], "Ajout d'Alice"
        )
        self.assertEqual(len(base.offers), 2)

    def test_notes_are_refused_before_any_write_when_no_account_is_known(self) -> None:
        base = FakeBase(acting_for=None)
        with self.assertRaises(personal.NoAccount):
            db.upsert_opportunities(base, [offer("A")])
        self.assertEqual((base.offers, base.readings, base.calls), ([], [], []))

    def test_catalogue_only_rows_need_no_account_and_create_no_reading(self) -> None:
        base = FakeBase(acting_for=None)
        bare = {k: v for k, v in offer("A").items() if k not in personal.PERSONAL_COLUMNS}
        report = db.upsert_opportunities(base, [bare])
        self.assertEqual((report.inserted, base.readings), (1, []))

    def test_a_missing_column_is_not_written_as_null(self) -> None:
        base = FakeBase(BEN)
        db.upsert_opportunities(base, [offer("A", deadline="2026-12-01")])
        partial = {k: v for k, v in offer("A", company="Acme bis").items() if k != "deadline"}
        db.upsert_opportunities(base, [partial])
        self.assertEqual(
            (base.offers[0]["company"], base.offers[0]["deadline"]), ("Acme bis", "2026-12-01")
        )


class DescriptionFingerprintTests(unittest.TestCase):
    """Le texte d'une annonce revue n'est plus téléchargé pour savoir s'il a changé : son
    empreinte (`description_md5`, migration 233) suffit, et une ligne dont le texte n'a pas
    changé est écrite sans lui (la base le garde)."""

    def scan(self, base: FakeBase, *rows: dict) -> db.UpsertReport:
        base.calls.clear()
        base.payloads.clear()
        base.selects.clear()
        return db.upsert_opportunities(base, list(rows))

    def catalogue_payloads(self, base: FakeBase) -> list[dict]:
        return [row for table, rows in base.payloads if table == "opportunity" for row in rows]

    def test_le_texte_d_une_annonce_revue_n_est_jamais_telecharge(self) -> None:
        base = FakeBase(BEN)
        self.scan(base, offer("A", description="un long texte"))
        self.scan(base, offer("A", description="un long texte"))
        view_cols = [cols for table, cols in base.selects if table == personal.VIEW]
        self.assertTrue(view_cols)
        self.assertTrue(all("description" not in cols.split(",") for cols in view_cols))
        self.assertIn(("opportunity", "id,description_md5"), base.selects)
        self.assertEqual(base.writes(), [])  # même texte : rien n'a changé

    def test_un_texte_inchange_repart_avec_un_autre_fait_sans_etre_telecharge(self) -> None:
        base = FakeBase(BEN)
        self.scan(base, offer("A", description="un long texte"))
        report = self.scan(base, offer("A", description="un long texte", deadline="2026-12-24"))
        self.assertEqual(report.updated, 1)
        [sent] = self.catalogue_payloads(base)
        # Envoyé (pas d'egress) : une ligne supprimée entre la lecture et l'écriture, recréée par
        # l'upsert, garde son texte.
        self.assertEqual(sent["description"], "un long texte")
        self.assertEqual(sent["deadline"], "2026-12-24")
        self.assertEqual(base.offers[0]["description"], "un long texte")

    def test_un_texte_change_est_ecrit(self) -> None:
        base = FakeBase(BEN)
        self.scan(base, offer("A", description="v1"))
        self.scan(base, offer("A", description="v2"))
        self.assertEqual(self.catalogue_payloads(base)[0]["description"], "v2")
        self.assertEqual(base.offers[0]["description"], "v2")

    def test_une_annonce_revue_sans_texte_garde_le_sien(self) -> None:
        base = FakeBase(BEN)
        self.scan(base, offer("A", description="v1"))
        self.scan(base, offer("A", description=None, deadline="2026-12-24"))
        self.assertNotIn("description", self.catalogue_payloads(base)[0])
        self.assertEqual(base.offers[0]["description"], "v1")

    def test_textes_gardes_et_textes_neufs_partent_en_lots_uniformes(self) -> None:
        base = FakeBase(BEN)
        self.scan(base, offer("A", description="a1"), offer("B", description="b1"))
        # Le faux client refuse un lot dont les lignes n'ont pas les mêmes colonnes.
        self.scan(
            base,
            offer("A", description="a2", deadline="2026-12-24"),
            offer("B", description="b1", deadline="2026-12-24"),
        )
        texts = {o["title"]: o["description"] for o in base.offers}
        self.assertEqual(texts, {"A": "a2", "B": "b1"})

    def test_une_offre_rouverte_ne_garde_pas_le_texte_de_la_source_fermee(self) -> None:
        base = FakeBase(BEN)
        self.scan(base, offer("A", source="jobspy:linkedin", description="texte LinkedIn"))
        self.scan(base, offer("A", source="ats:greenhouse:acme", description=None))
        self.assertIsNone(base.offers[0]["description"])

    def test_une_panne_de_l_empreinte_relit_le_texte_cette_fois_seulement(self) -> None:
        base = FakeBase(BEN)
        self.scan(base, offer("A", description="v1"))
        base.md5_error = "57014: canceling statement due to statement timeout"
        self.scan(base, offer("A", description="v2"))
        self.assertIn(("opportunity", "id,description"), base.selects)
        self.assertEqual(base.offers[0]["description"], "v2")
        base.md5_error = None
        self.scan(base, offer("A", description="v2"))
        self.assertIn(("opportunity", "id,description_md5"), base.selects)
        self.assertEqual(base.writes(), [])

    def test_sans_la_migration_233_le_texte_est_relu_comme_avant(self) -> None:
        base = FakeBase(BEN)
        base.has_md5 = False
        self.scan(base, offer("A", description="v1"))
        self.scan(base, offer("A", description="v1", deadline="2026-12-24"))
        self.assertIn(("opportunity", "id,description"), base.selects)
        self.assertEqual(self.catalogue_payloads(base)[0]["description"], "v1")
        self.scan(base, offer("A", description="v2", deadline="2026-12-24"))
        self.assertEqual(base.offers[0]["description"], "v2")


class KeyedBase(FakeBase):
    """Une base qui a la migration 105 : `kairo_catalogue_by_url` retrouve l'offre du
    catalogue de même clé d'annonce (ici : le numéro en fin d'adresse)."""

    @staticmethod
    def _key(url: str) -> str:
        match = re.search(r"(\d+)\D*$", url)
        return match.group(1) if match else url

    def rpc(self, name: str, params: dict) -> SimpleNamespace:
        assert name == "kairo_catalogue_by_url", name
        self.calls.append((name, "read"))
        found = []
        for url in params["p_urls"]:
            match = next(
                (
                    o
                    for o in self.offers
                    if o.get("added_by") is None
                    and o.get("url")
                    and self._key(o["url"]) == self._key(url)
                ),
                None,
            )
            if match:
                found.append({"url": url, "id": match["id"]})
        return SimpleNamespace(execute=lambda: SimpleNamespace(data=found))


class TimingOutBase(FakeBase):
    """Une base dont `kairo_catalogue_by_url` existe mais ne répond pas à temps."""

    def rpc(self, name: str, params: dict) -> SimpleNamespace:
        def timeout() -> None:
            raise RuntimeError("canceling statement due to statement timeout")

        return SimpleNamespace(execute=timeout)


class UpsertFindsAPostingUnderAnotherAddressTests(unittest.TestCase):
    """L'empreinte d'une annonce directe change (son identifiant y entre) et son adresse peut
    avoir changé de forme : l'offre déjà au catalogue est mise à jour EN PLACE, pas doublée."""

    OLD = dict(
        dedupe_hash="h-contenu",
        url="https://job-boards.greenhouse.io/acme/jobs/700",
        source="ats:greenhouse:acme",
    )
    NEW = dict(
        dedupe_hash="h-annonce-700",
        url="https://www.acme.com/jobs?gh_jid=700",
        source="ats:greenhouse:acme",
    )

    def test_retrouvee_par_sa_cle_d_annonce(self) -> None:
        base = KeyedBase(BEN)
        db.upsert_opportunities(base, [offer("Quant Intern", **self.OLD)])
        report = db.upsert_opportunities(base, [offer("Quant Intern", **self.NEW, score=90)])

        self.assertEqual((report.inserted, report.updated, report.errors), (0, 1, []))
        (row,) = base.offers
        self.assertEqual((row["dedupe_hash"], row["url"]), ("h-annonce-700", self.NEW["url"]))
        self.assertEqual(base.reading("Quant Intern")["score"], 90)  # la note suit l'offre

    def test_une_autre_annonce_reste_une_nouvelle_offre(self) -> None:
        base = KeyedBase(BEN)
        db.upsert_opportunities(base, [offer("Quant Intern", **self.OLD)])
        other = dict(
            dedupe_hash="h-annonce-701",
            url="https://www.acme.com/jobs?gh_jid=701",
            source="ats:greenhouse:acme",
        )
        report = db.upsert_opportunities(base, [offer("Quant Intern", **other)])
        self.assertEqual((report.inserted, report.updated), (1, 0))
        self.assertEqual(len(base.offers), 2)  # deux annonces homonymes : deux offres

    def test_la_meme_annonce_deux_fois_dans_un_lot_ne_s_ecrit_qu_une_fois(self) -> None:
        """Une annonce rendue sous deux formes d'adresse par un même scan : l'une retrouve
        l'offre par son adresse, l'autre par sa clé d'annonce. Une seule mise à jour — sans
        quoi la source, l'adresse et l'empreinte de l'offre basculeraient à chaque scan."""
        base = KeyedBase(BEN)
        db.upsert_opportunities(base, [offer("Quant Intern", **self.OLD)])
        same_address = {**self.OLD, "dedupe_hash": "h-annonce-700"}
        report = db.upsert_opportunities(
            base,
            [offer("Quant Intern", **same_address), offer("Quant Intern", **self.NEW)],
        )

        self.assertEqual((report.inserted, report.updated, report.errors), (0, 1, []))
        (row,) = base.offers
        self.assertEqual(row["url"], self.OLD["url"])  # la première du lot fait foi

    def test_sans_la_migration_105_l_ingestion_fait_comme_avant(self) -> None:
        base = FakeBase(BEN)  # PostgREST ne connaît pas la fonction (PGRST202)
        db.upsert_opportunities(base, [offer("Quant Intern", **self.OLD)])
        report = db.upsert_opportunities(base, [offer("Quant Intern", **self.NEW)])
        self.assertEqual((report.inserted, report.errors), (1, []))

    def test_une_lecture_en_panne_n_est_pas_une_migration_absente(self) -> None:
        """Un délai dépassé pendant le rapprochement ne doit pas faire passer pour nouvelles
        des offres déjà au catalogue : l'ingestion s'arrête, rien n'est écrit."""
        base = TimingOutBase(BEN)
        base.offers.append({"id": "cat", "added_by": None, "title": "Quant Intern", **self.OLD})
        with self.assertRaises(RuntimeError):
            db.upsert_opportunities(base, [offer("Quant Intern", **self.NEW)])
        self.assertEqual(len(base.offers), 1)

    def test_l_offre_privee_d_un_compte_n_est_jamais_rapprochee(self) -> None:
        base = KeyedBase(BEN)
        base.offers.append(
            {
                "id": "priv",
                "added_by": ALICE,
                "title": "Quant Intern",
                "dedupe_hash": "manual:alice:x",
                "url": self.OLD["url"],
            }
        )
        report = db.upsert_opportunities(base, [offer("Quant Intern", **self.NEW)])
        self.assertEqual(report.inserted, 1)
        self.assertEqual(
            next(o for o in base.offers if o["id"] == "priv")["dedupe_hash"], "manual:alice:x"
        )


class AnsweringBase(FakeBase):
    """Une base qui répond à `kairo_source_is_public` (migrations 070 / 106)."""

    def __init__(self, user: str, *, public: bool) -> None:
        super().__init__(user)
        self.public, self.asked = public, []

    def rpc(self, name: str, params: dict) -> SimpleNamespace:
        if name != "kairo_source_is_public":
            return super().rpc(name, params)
        self.asked.append(params["p_source"])
        return SimpleNamespace(execute=lambda: SimpleNamespace(data=self.public))


class ReservedSourceWriteTests(unittest.TestCase):
    """Fermé par défaut, au seul endroit où le catalogue s'écrit : les offres d'une source
    que le fichier réserve au propriétaire ne sont écrites que si la BASE la tient pour
    fermée (migration 106 appliquée, registre synchronisé). Sinon elles entreraient ouvertes.
    Vaut pour l'ingestion comme pour `add_postings.py`."""

    RESERVED = "ats:socgen:careers.societegenerale.com"
    ROWS = (
        dict(
            title="Stage Contrôle de Gestion",
            source=RESERVED,
            dedupe_hash="h-sg",
            url="https://careers.societegenerale.com/offres-d-emploi/stage-26000H6B-fr",
        ),
        dict(
            title="Quant Intern",
            source="ats:greenhouse:drweng",
            dedupe_hash="h-drw",
            url="https://job-boards.greenhouse.io/drweng/jobs/1",
        ),
    )

    def write(self, base: FakeBase) -> db.UpsertReport:
        rows = [offer(**row) for row in self.ROWS]
        return db.upsert_opportunities(base, rows, reserved={self.RESERVED})

    def test_la_base_tient_la_source_pour_fermee_tout_s_ecrit(self) -> None:
        base = AnsweringBase(BEN, public=False)
        report = self.write(base)
        self.assertEqual((report.inserted, report.errors), (2, []))
        self.assertEqual(base.asked, [self.RESERVED])  # seule la source réservée est demandée

    def test_la_base_la_croit_ouverte_ses_offres_sont_retenues(self) -> None:
        base = AnsweringBase(BEN, public=True)
        report = self.write(base)
        self.assertEqual([o["title"] for o in base.offers], ["Quant Intern"])
        self.assertEqual(report.inserted, 1)
        self.assertEqual(len(report.errors), 1)
        self.assertIn(self.RESERVED, report.errors[0])
        self.assertIn("1 offre", report.errors[0])

    def test_la_base_ne_repond_pas_ses_offres_sont_retenues(self) -> None:
        base = FakeBase(BEN)  # PGRST202 : la base ne connaît pas la fonction
        report = self.write(base)
        self.assertEqual([o["title"] for o in base.offers], ["Quant Intern"])
        self.assertEqual(len(report.errors), 1)

    def test_sans_source_reservee_la_base_n_est_pas_interrogee(self) -> None:
        base = AnsweringBase(BEN, public=True)
        rows = [
            offer(
                "Quant Intern",
                source="ats:greenhouse:drweng",
                dedupe_hash="h-drw",
                url="https://job-boards.greenhouse.io/drweng/jobs/1",
            )
        ]
        db.upsert_opportunities(base, rows, reserved={self.RESERVED})
        self.assertEqual(base.asked, [])


class ProfileBaseTests(unittest.TestCase):
    """profile.yaml est le profil de BEN : il ne sert de base qu'à lui."""

    YAML = {
        "headline": "Étudiant EPFL, stage quant", "global_context": "contexte de Ben",
        "domains": ["quant"], "priority_companies": ["Jane Street"], "core_keywords": ["c++"],
        "keywords": ["python"], "exclude_keywords": ["senior"], "locations": ["Zurich"],
        "exclude_locations": [], "seniority_terms": ["staff", "principal"],
        "drop_explicit_seniority": True, "alert_threshold": 70,
    }  # fmt: skip

    class _Db:
        def __init__(self, owner: bool, row: dict | None) -> None:
            self.kairo_user_id, self.kairo_is_owner, self.row = "u", owner, row

        def table(self, _name):
            return self

        def select(self, _cols):
            return self

        def eq(self, *_a):
            return self

        def limit(self, _n):
            return self

        def execute(self):
            return SimpleNamespace(data=[self.row] if self.row else [])

    def test_the_owner_keeps_his_yaml_under_his_settings(self) -> None:
        merged = db.merge_profile_from_db(
            self._Db(True, {"headline": "Réglé dans l'app", "keywords": []}), self.YAML
        )
        self.assertEqual(merged["headline"], "Réglé dans l'app")
        self.assertEqual(
            (merged["keywords"], merged["priority_companies"]), (["python"], ["Jane Street"])
        )

    def test_another_account_never_starts_from_bens_profile(self) -> None:
        row = {
            "headline": "Stage data pour Alice",
            "keywords": ["sql"],
            "exclude_keywords": [],
            "locations": [],
        }
        merged = db.merge_profile_from_db(self._Db(False, row), self.YAML)
        self.assertEqual(
            (merged["headline"], merged["keywords"]), ("Stage data pour Alice", ["sql"])
        )
        for key in (
            "global_context",
            "domains",
            "priority_companies",
            "core_keywords",
            "exclude_keywords",
            "locations",
        ):
            self.assertIn(merged[key], ("", []), key)
        self.assertNotIn("Ben", repr(merged))
        # Le vocabulaire des règles, lui, vaut pour tout le monde.
        self.assertEqual(
            (merged["seniority_terms"], merged["drop_explicit_seniority"]),
            (["staff", "principal"], True),
        )

    def test_an_account_without_settings_gets_an_empty_profile_not_bens(self) -> None:
        merged = db.merge_profile_from_db(self._Db(False, None), self.YAML)
        self.assertEqual(
            (merged["headline"], merged["keywords"], merged["priority_companies"]), ("", [], [])
        )


if __name__ == "__main__":
    unittest.main()
