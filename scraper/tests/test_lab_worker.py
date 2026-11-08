"""Le job `lab_contact` du worker (écrire à un labo) : deux passes, sur FakeDb, sans réseau.

1. Publications : pour chaque responsable demandé, OpenAlex lu par l'identifiant collé (jamais
   par le nom), les publications remplacées, la demande close — ou l'erreur dite.
2. Brouillons : chaque brouillon en file reçoit le texte vérifié par le code, ou l'échec ; le
   modèle ne lit que les publications choisies, les faits de la personne (profil, lignes de son
   CV) sans adresse ni numéro, et la période qu'elle a donnée."""

from __future__ import annotations

import json
import os
from datetime import UTC, datetime
from unittest import mock

import pytest

import lab_contact as lc
import lab_worker as lw
import llm_worker
from scoring import llm, plans, routing
from scoring.backends import Completion
from tests.fakes import OWNER, FakeDb
from tests.test_lab_contact import WORKS

EXT = "client@example.com"

NOW = datetime(2026, 10, 26, 9, tzinfo=UTC)


def world() -> FakeDb:
    return FakeDb(
        {
            "lab_contact": [
                {"id": "c1", "user_id": "u1", "first_name": "Ada", "last_name": "Lovelace",
                 "lab_name": "Analytical Lab", "institution": "EPFL",
                 "page_url": "https://lab.epfl.ch/", "author_ref": "0000-0002-1825-0097",
                 "period": "juin à août 2027", "language": "fr",
                 "papers_requested_at": "2026-10-26T08:59:00+00:00", "papers_error": None},
                {"id": "c2", "user_id": "u1", "first_name": "Bob", "last_name": "B",
                 "institution": "ETH", "page_url": "https://b.ethz.ch/", "author_ref": "A123456",
                 "papers_requested_at": None, "language": "en"},
            ],
            "lab_paper": [
                {"id": "old", "user_id": "u1", "lab_contact_id": "c1",
                 "work_id": "https://openalex.org/W0", "title": "Old", "url": "https://x.org"},
            ],
            "profile": [{"user_id": "u1", "school": "EPFL", "study_level": "bsc", "study_year": 2}],
            "cv_line": [
                {"user_id": "u1", "kind": "project", "retired_at": None,
                 "text": "Transformer from scratch en PyTorch — me@example.com +41 79 123 45 67"},
                {"user_id": "u1", "kind": "bullet", "retired_at": "2026-10-01", "text": "Retirée"},
            ],
        }
    )  # fmt: skip


AUTHOR = {"results": [{"id": "https://openalex.org/A5023888391", "display_name": "Ada Lovelace"}]}


def openalex(url: str) -> dict:
    return AUTHOR if "/authors?" in url else WORKS


def test_les_publications_sont_lues_par_l_identifiant_et_remplacees() -> None:
    db = world()
    asked: list[str] = []

    def get_json(url: str) -> dict:
        asked.append(url)
        return openalex(url)

    assert lw.papers_pass(db, "u1", get_json=get_json, now=NOW) == 1
    # L'ORCID désigne d'abord UN auteur d'OpenAlex ; ses publications se lisent par son id.
    assert asked == [
        lc.author_url(("orcid", "0000-0002-1825-0097")),
        lc.works_url(("openalex", "A5023888391")),
    ]
    titles = [p["title"] for p in db.store["lab_paper"]]
    assert titles == [
        "Scaling Laws for Sparse Mixture-of-Experts",
        "Robust Retrieval for Long Contexts",
    ]
    c1 = db.store["lab_contact"][0]
    assert c1["papers_requested_at"] is None and c1["papers_error"] is None


def test_un_orcid_ambigu_n_est_pas_lu() -> None:
    """Un ORCID rattaché à plusieurs auteurs d'OpenAlex mélangerait leurs publications."""
    db = world()
    two = {"results": [{"id": "https://openalex.org/A1111"}, {"id": "https://openalex.org/A2222"}]}
    asked: list[str] = []

    def get_json(url: str) -> dict:
        asked.append(url)
        return two

    lw.papers_pass(db, "u1", get_json=get_json, now=NOW)
    assert db.store["lab_contact"][0]["papers_error"] == "ambiguous"
    assert len(asked) == 1  # aucune publication demandée
    assert db.store["lab_paper"][0]["work_id"] == "https://openalex.org/W0"  # rien d'effacé


def test_aucune_publication_ou_panne_se_dit() -> None:
    db = world()
    assert lw.papers_pass(db, "u1", get_json=lambda _: {"results": []}, now=NOW) == 1
    assert db.store["lab_contact"][0]["papers_error"] == "not_found"

    def boom(_: str) -> dict:
        raise RuntimeError("panne")

    db = world()
    lw.papers_pass(db, "u1", get_json=boom, now=NOW)
    assert db.store["lab_contact"][0]["papers_error"] == "error"
    assert db.store["lab_paper"][0]["work_id"] == "https://openalex.org/W0"  # rien d'effacé


def draft_world() -> FakeDb:
    db = world()
    lw.papers_pass(db, "u1", get_json=openalex, now=NOW)
    db.store["lab_draft"] = [
        {"id": "d1", "user_id": "u1", "lab_contact_id": "c1", "status": "queued",
         "papers": ["https://openalex.org/W1"]},
    ]  # fmt: skip
    return db


ANSWER = {
    "subject": "Stage d'été 2027",
    "body": "Bonjour Professeure Lovelace,\n\nJ'ai lu [P1]. En 2e année à l'EPFL, j'ai écrit un "
    "Transformer from scratch.\n\nPourriez-vous m'accueillir de juin à août 2027 ?",
    "linkedin": "Bonjour, vos travaux m'intéressent ; je cherche un stage d'été 2027 chez vous.",
}


def test_un_brouillon_verifie_est_pret() -> None:
    db = draft_world()
    prompts: list[str] = []

    def complete(system: str, user: str) -> str:
        prompts.append(user)
        return json.dumps(ANSWER)

    assert lw.drafts_pass(db, "u1", complete=complete, now=NOW, model="m") == ["d1"]
    draft = db.store["lab_draft"][0]
    assert draft["status"] == "ready"
    assert "« Scaling Laws for Sparse Mixture-of-Experts » (2026)" in draft["body"]
    assert draft["cited"] == ["https://openalex.org/W1"]
    # Le modèle ne lit ni l'adresse, ni le numéro, ni une ligne retirée du CV.
    assert "me@example.com" not in prompts[0] and "79 123" not in prompts[0]
    assert "Retirée" not in prompts[0]
    assert "[P1] Scaling Laws" in prompts[0] and "Robust Retrieval" not in prompts[0]


def test_un_brouillon_qui_invente_echoue_sans_rien_montrer() -> None:
    db = draft_world()
    bad = {**ANSWER, "body": "Voir https://evil.example et [P1]."}
    lw.drafts_pass(db, "u1", complete=lambda s, u: json.dumps(bad), now=NOW, model="m")
    draft = db.store["lab_draft"][0]
    assert (draft["status"], draft["error"], draft.get("body")) == ("failed", "rejected", None)


# --------------------------------------------------------------------------------------------- #
# Le job dans le worker : routage, quota, interrupteur, comptage (`llm_worker.run_lab_job`).
# --------------------------------------------------------------------------------------------- #
class FakeModel(llm.LLMClient):
    def __init__(self, *, billed: bool, answer: object = ANSWER) -> None:
        super().__init__(model="claude-haiku-5-5")
        self.billed, self.name, self.answer = billed, ("sdk" if billed else "claude-cli"), answer
        self.seen: list[str] = []

    def _call(self, system: str, user: str, max_out: int, schema: dict | None) -> Completion:
        self.seen.append(user)
        return Completion(text=json.dumps(self.answer), input_tokens=2500, output_tokens=500,
                          cost_usd=0.001)  # fmt: skip


@pytest.fixture
def job_world():
    env = {"ALLOWED_EMAIL": OWNER, "KAIRO_SPEND_CAP_USD": "50", plans.LAB_PUBLIC_ENV: "1"}
    with mock.patch.dict(os.environ, env):
        db = draft_world()
        db.store["lab_contact"][0]["papers_requested_at"] = "2026-10-26T08:59:00+00:00"
        db.store.update(
            {
                "kairo_users": [{"id": "u1", "email": EXT}, {"id": "u0", "email": OWNER}],
                "subscription": [{"user_id": "u1", "plan": plans.PRO, "status": "active"}],
                "llm_quota": [],
                "llm_usage": [],
                "llm_job": [
                    {"id": "job-1", "user_id": "u1", "kind": lw.KIND, "payload": {},
                     "backend": routing.SDK, "status": "queued", "attempts": 0}
                ],
            }
        )  # fmt: skip
        yield db


def run(db: FakeDb, model: FakeModel, backend: str = routing.SDK) -> str:
    job = db.store["llm_job"][0]
    email = OWNER if job["user_id"] == "u0" else EXT
    wanted = routing.SDK if model.billed else routing.CLI
    with mock.patch.object(
        routing, "resolve_for_user", return_value=routing.Route(email, wanted, model, [])
    ):
        return llm_worker.run_job(db, job, backend, log=lambda _: None, get_json=openalex)


def test_le_job_lit_les_publications_puis_ecrit_les_brouillons_comptes(job_world) -> None:
    model = FakeModel(billed=True)
    assert run(job_world, model) == "done"
    assert job_world.store["lab_draft"][0]["status"] == "ready"
    assert job_world.store["lab_contact"][0]["papers_requested_at"] is None
    assert [(u["kind"], u["items"]) for u in job_world.store["llm_usage"]] == [(lw.KIND, 1)]
    assert job_world.store["llm_job"][0]["status"] == "done"


def test_quota_atteint_le_brouillon_le_dit_sans_appel(job_world) -> None:
    month = datetime.now(UTC).replace(day=1, hour=0, minute=0, second=1, microsecond=0)
    limit = plans.LIMITS[plans.PRO]["lab_drafts_per_month"]
    job_world.store["llm_usage"] += [
        {"user_id": "u1", "kind": lw.KIND, "items": 1, "cost_usd": 0.0001,
         "created_at": month.isoformat()}
    ] * limit  # fmt: skip
    model = FakeModel(billed=True)
    run(job_world, model)
    assert model.seen == []
    assert (
        job_world.store["lab_draft"][0]["status"],
        job_world.store["lab_draft"][0]["error"],
    ) == (
        "failed",
        "quota",
    )


def test_l_interrupteur_ferme_les_brouillons_des_comptes_publics(job_world) -> None:
    with mock.patch.dict(os.environ, {plans.LAB_PUBLIC_ENV: "0"}):
        run(job_world, FakeModel(billed=True))
    assert job_world.store["lab_draft"][0]["error"] == "closed"


def test_les_brouillons_sont_reserves_au_proprietaire_au_depart(job_world) -> None:
    """Décision de Ben (27/10) : sans `KAIRO_LAB_PUBLIC=1` sur le service, un compte public n'a
    pas de brouillon (« closed », aucun appel) ; les publications se lisent quand même."""
    os.environ.pop(plans.LAB_PUBLIC_ENV, None)
    model = FakeModel(billed=True)
    run(job_world, model)
    assert model.seen == []
    assert job_world.store["lab_draft"][0]["error"] == "closed"
    assert job_world.store["lab_contact"][0]["papers_requested_at"] is None
    assert plans.lab_public_open({}) is False
    assert plans.lab_public_open({plans.LAB_PUBLIC_ENV: "1"}) is True
    # Même lecture que l'écran (`draftsOpen` : « 1 » seulement).
    assert plans.lab_public_open({plans.LAB_PUBLIC_ENV: "true"}) is False


def test_un_job_sur_le_mauvais_backend_est_refuse(job_world) -> None:
    model = FakeModel(billed=True)
    assert run(job_world, model, backend=routing.CLI) == "failed"
    assert model.seen == []
    assert job_world.store["lab_draft"][0]["error"] == "error"
    assert job_world.store["lab_contact"][0]["papers_error"] == "error"


def test_le_proprietaire_passe_par_son_abonnement_sans_usage(job_world) -> None:
    for table in ("lab_contact", "lab_paper", "lab_draft", "llm_job", "profile", "cv_line"):
        for row in job_world.store[table]:
            row["user_id"] = "u0"
    job_world.store["llm_job"][0]["backend"] = routing.CLI
    assert run(job_world, FakeModel(billed=False), backend=routing.CLI) == "done"
    assert job_world.store["lab_draft"][0]["status"] == "ready"
    assert job_world.store["llm_usage"] == []


# --------------------------------------------------------------------------------------------- #
# Relecture de la partie 2 : une écriture refusée par la base ne fait jamais tomber le job, ne met
# aucun contenu au journal, et n'efface pas les publications déjà lues.
# --------------------------------------------------------------------------------------------- #
class Flaky(FakeDb):
    def __init__(self, store: dict, table: str, when) -> None:
        super().__init__(store)
        self.fail_table, self.when = table, when

    def table(self, name):
        t = super().table(name)
        if name == self.fail_table:
            run = t.execute

            def execute():
                if self.when(t):
                    raise RuntimeError("PGRST: value too long — Bonjour Professeure Lovelace")
                return run()

            t.execute = execute
        return t


def test_une_ecriture_refusee_du_brouillon_le_dit_sans_tomber() -> None:
    db = draft_world()
    flaky = Flaky(db.store, "lab_draft", lambda t: (t._update or {}).get("status") == "ready")
    out = lw.drafts_pass(flaky, "u1", complete=lambda s, u: json.dumps(ANSWER), now=NOW, model="m")
    assert out == ["d1"]
    draft = db.store["lab_draft"][0]
    assert (draft["status"], draft["error"]) == ("failed", "error")


class RefusesInsert(FakeDb):
    """La base refuse l'insertion des publications (rien n'est écrit, comme PostgREST)."""

    def table(self, name):
        t = super().table(name)
        if name == "lab_paper":

            def refused(_rows):
                raise RuntimeError("PGRST: violates check constraint")

            t.insert = lambda rows: mock.Mock(execute=lambda: refused(rows))
        return t


def test_une_insertion_refusee_garde_les_publications() -> None:
    db = world()
    lw.papers_pass(RefusesInsert(db.store), "u1", get_json=openalex, now=NOW)
    assert [p["work_id"] for p in db.store["lab_paper"]] == ["https://openalex.org/W0"]
    assert db.store["lab_contact"][0]["papers_error"] == "error"


def test_les_faits_gardent_les_noms_de_technologies() -> None:
    db = world()
    db.store["cv_line"] = [
        {"user_id": "u1", "kind": "project", "retired_at": None,
         "text": "Kairo, app Next.js et Node.js — https://kairo.app, me@x.org"},
    ]  # fmt: skip
    facts = lw.facts_of(db, "u1")
    assert "Next.js" in facts and "Node.js" in facts
    assert "kairo.app" not in facts and "me@x.org" not in facts
