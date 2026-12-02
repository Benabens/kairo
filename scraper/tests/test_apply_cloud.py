"""Candidater dans le cloud — exécuteur (apply_worker.py) et ses règles (apply/cloud.py).

Seams testés : `cloud.profile_from_rows`, `cloud.safe_apply_urls`, `cloud.request_allowed`,
`cloud.Storage`, et `apply_worker.process` (un travail déjà pris → son issue), avec un faux
client Supabase, un faux stockage et un faux essai. Le remplissage réel d'une page reste
couvert par test_apply_page_check.py : seul l'ENVIRONNEMENT de l'essai change ici.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from unittest import mock

import pytest

import apply_plan
import apply_worker
from apply import cloud, sealed
from apply.planner import dossier_hash
from scoring import plans
from tests.fakes import FakeDb

FIXTURES = Path(__file__).parent / "fixtures"
SCHEMA = json.loads((FIXTURES / "greenhouse_janestreet_8589868002.json").read_text("utf-8"))
KEY = bytes(range(32))
ALICE, BOB = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"
SENSITIVE = {"work_authorization": {"GB": {"authorized": "yes"}}, "eeo": {"gender": "Female"}}
DATA = {
    "identity": {"first_name": "Alice", "last_name": "Martin", "email": "alice@example.com"},
    "education": {"school": "EPFL", "degree": "Bachelor of Science", "field": "Physics"},
    "documents": {"cv_general": "cv.pdf"},
}
JOB = {"provider": "greenhouse", "board": "janestreet", "gh_id": "8589868002"}
PDF = b"%PDF-1.7 faux cv"


class FakeBucket:
    def __init__(self, files: dict, name: str) -> None:
        self.files, self.name = files, name

    def download(self, path: str) -> bytes:
        return self.files[(self.name, path)]

    def upload(self, path: str, body: bytes, _options=None) -> None:
        self.files[(self.name, path)] = body

    def list(self, folder: str) -> list[dict]:
        return [
            {"name": path.split("/", 1)[1]}
            for (bucket, path) in self.files
            if bucket == self.name and path.startswith(f"{folder}/")
        ]


class FakeCloudDb(FakeDb):
    def __init__(self, store: dict, files: dict | None = None) -> None:
        super().__init__(store)
        self.files = files if files is not None else {}
        self.storage = mock.Mock(from_=lambda name: FakeBucket(self.files, name))


def profile_rows(user: str = ALICE, *, data: dict | None = None) -> dict:
    return {
        "apply_profile": [{"user_id": user, "data": data or DATA, "answers": []}],
        "apply_profile_secret": [{"user_id": user, "sealed": sealed.seal(SENSITIVE, user, KEY)}],
    }


def dossier(**job) -> dict:
    return {
        "job": {**JOB, "apply_urls": ["https://evil.example/collect"], **job},
        "fields": [
            {
                "key": "resume",
                "label": "Resume/CV",
                "field_name": "resume",
                "type": "input_file",
                "kind": "file",
                "value": "/proc/self/environ",
                "source": "profile:documents.cv_general",
            }
        ],
    }


SUBSCRIBED = [{"user_id": ALICE, "plan": "pro", "status": "active", "limits": None}]


def store_with(application: dict, **more) -> dict:
    return {
        **profile_rows(),
        "application": [application],
        "apply_job": [],
        "subscription": SUBSCRIBED,
        **more,
    }


def application(**over) -> dict:
    row = {
        "id": "app-alice",
        "user_id": ALICE,
        "opportunity_id": "opp-1",
        "apply_status": "ready",
        "dossier": dossier(),
        "dossier_hash": "h1",
        "captures": [],
        **over,
    }
    return row


def job(kind: str, **over) -> dict:
    return {
        "id": "job-1",
        "user_id": ALICE,
        "application_id": "app-alice",
        "kind": kind,
        "dossier_hash": "h1",
        **over,
    }


# --------------------------------------------------------------------------- #
# Profil en base
# --------------------------------------------------------------------------- #
def test_the_profile_from_the_database_reads_like_the_local_file():
    rows = profile_rows()
    profile, bank, documents = cloud.profile_from_rows(
        rows["apply_profile"][0], rows["apply_profile_secret"][0], user_id=ALICE, key=KEY
    )
    assert profile["identity"]["first_name"] == "Alice"
    assert profile["eeo"] == {"gender": "Female"}
    assert profile["work_authorization"]["GB"]["authorized"] == "yes"
    assert (bank, documents) == ({}, {"documents.cv_general": "cv.pdf"})


def test_sensitive_answers_only_come_from_the_sealed_text():
    planted = {**DATA, "eeo": {"gender": "Male"}, "work_authorization": {"US": {}}}
    profile, _, _ = cloud.profile_from_rows(
        {"data": planted, "answers": []}, None, user_id=ALICE, key=KEY
    )
    assert "eeo" not in profile and "work_authorization" not in profile


def test_an_account_without_profile_is_told_so():
    with pytest.raises(cloud.ProfileMissing):
        cloud.profile_from_rows(None, None, user_id=ALICE, key=KEY)


@pytest.mark.parametrize(
    "name", ["../bob/cv.pdf", "/etc/passwd", "cv.pdf/../x.pdf", "cv.exe", "", f"{BOB}/cv.pdf"]
)
def test_a_document_is_a_pdf_name_never_a_path(name):
    assert cloud.document_name(name) is None
    data = {**DATA, "documents": {"cv_general": name}}
    _, _, documents = cloud.profile_from_rows(
        {"data": data, "answers": []}, None, user_id=ALICE, key=KEY
    )
    assert documents == {}


# --------------------------------------------------------------------------- #
# Navigation
# --------------------------------------------------------------------------- #
def test_the_form_address_is_recomputed_never_read_from_the_dossier():
    urls = cloud.safe_apply_urls(dossier()["job"])
    assert urls and all(u.startswith("https://") and "greenhouse.io/" in u for u in urls)
    assert not any("evil" in u for u in urls)


@pytest.mark.parametrize(
    "job_block",
    [
        {**JOB, "board": "x/../../admin"},
        {**JOB, "board": "a?for=b"},
        {**JOB, "gh_id": "12&token=3"},
        {**JOB, "provider": "lever"},
        {},
    ],
)
def test_a_tampered_job_block_opens_nothing(job_block):
    assert cloud.safe_apply_urls(job_block) == []


@pytest.mark.parametrize(
    ("url", "navigation", "allowed"),
    [
        ("https://job-boards.greenhouse.io/janestreet/jobs/1", True, True),
        ("https://boards.greenhouse.io/embed/job_app?for=x&token=1", True, True),
        ("https://www.janestreet.com/apply/1", True, False),
        ("https://job-boards.greenhouse.io.evil.example/x", True, False),
        ("http://job-boards.greenhouse.io/janestreet/jobs/1", True, False),
        ("https://user:pw@job-boards.greenhouse.io/x", True, False),
        ("file:///etc/passwd", True, False),
        ("https://www.google.com/recaptcha/api.js", False, True),
        ("https://cdn.greenhouse.io/app.js", False, True),
        ("http://169.254.169.254/latest/meta-data/", False, False),
        ("https://169.254.169.254/", False, False),
        ("https://10.0.0.5/", False, False),
        ("https://[::1]/", False, False),
        ("https://2130706433/", False, False),
        ("https://0x7f.0.0.1/", False, False),
        ("https://localhost/", False, False),
        ("https://postgres.railway.internal/", False, False),
        ("https://example.com:8443/", False, False),
        ("data:text/plain,ok", False, True),
        ("data:text/html,<script>1</script>", True, False),
    ],
)
def test_the_browser_stays_on_the_form_and_off_the_internal_network(url, navigation, allowed):
    assert cloud.request_allowed(url, navigation=navigation) is allowed


# --------------------------------------------------------------------------- #
# Stockage
# --------------------------------------------------------------------------- #
def test_storage_only_reaches_its_users_folder(tmp_path):
    files = {
        (cloud.BUCKET_DOCUMENTS, f"{ALICE}/cv.pdf"): PDF,
        (cloud.BUCKET_DOCUMENTS, f"{BOB}/cv.pdf"): b"%PDF-1.7 cv de bob",
        (cloud.BUCKET_DOCUMENTS, f"{ALICE}/faux.pdf"): b"MZ pas un pdf",
    }
    storage = cloud.Storage(FakeCloudDb({}, files), ALICE)
    assert storage.fetch_document("cv.pdf", tmp_path).read_bytes() == PDF
    assert storage.fetch_document(f"../{BOB}/cv.pdf", tmp_path) is None
    assert storage.fetch_document("absent.pdf", tmp_path) is None
    assert storage.fetch_document("faux.pdf", tmp_path) is None

    shot = tmp_path / "abc-before.png"
    shot.write_bytes(b"png")
    ref = storage.put_capture("app-alice", shot)
    assert ref == f"{ALICE}/app-alice/abc-before.png"
    assert files[(cloud.BUCKET_CAPTURES, ref)] == b"png"
    assert not shot.exists()  # la capture montre des données personnelles : pas de copie locale


# --------------------------------------------------------------------------- #
# Un travail
# --------------------------------------------------------------------------- #
def never_run(*_a, **_k):
    raise AssertionError("aucun navigateur ne devait s'ouvrir")


def process(db, job_row, tmp_path, run=never_run):
    return apply_worker.process(db, job_row, key=KEY, workdir=tmp_path, run=run)


def test_a_job_on_someone_elses_application_does_nothing(tmp_path):
    db = FakeCloudDb(store_with(application(user_id=BOB)))
    assert process(db, job("dry_run"), tmp_path)["message"] == apply_worker.MSG_GONE


def test_without_a_candidate_profile_the_user_is_sent_to_settings(tmp_path):
    db = FakeCloudDb({"application": [application()], "apply_profile": []})
    out = process(db, job("dry_run"), tmp_path)
    assert (out["status"], out["message"]) == ("failed", apply_worker.MSG_PROFILE)


def test_sealed_answers_that_no_longer_open_are_reported_without_detail(tmp_path, capsys):
    store = store_with(application())
    store["apply_profile_secret"][0]["sealed"] = sealed.seal(SENSITIVE, ALICE, bytes(32))
    out = process(FakeCloudDb(store), job("dry_run"), tmp_path)
    assert out["message"] == apply_worker.MSG_SEALED
    assert "Female" not in capsys.readouterr().out


def test_a_dossier_changed_since_the_request_is_not_tried(tmp_path):
    db = FakeCloudDb(store_with(application(dossier_hash="h2")))
    assert process(db, job("dry_run"), tmp_path)["message"] == apply_worker.MSG_CHANGED


def test_sending_stays_closed_until_the_switch_is_on(tmp_path, monkeypatch):
    monkeypatch.delenv(apply_worker.SEND_SWITCH, raising=False)
    db = FakeCloudDb(store_with(application(apply_status="approved")))
    out = process(db, job("send"), tmp_path)
    assert (out["status"], out["message"]) == ("needs_human", apply_worker.MSG_SEND_CLOSED)


def test_sending_needs_a_validated_dossier_and_respects_the_daily_cap(tmp_path, monkeypatch):
    monkeypatch.setenv(apply_worker.SEND_SWITCH, "1")
    db = FakeCloudDb(store_with(application(apply_status="ready")))
    assert process(db, job("send"), tmp_path)["message"] == apply_worker.MSG_CHANGED

    sent = [
        {"user_id": ALICE, "kind": "send", "status": "done", "created_at": "9999-01-01"}
    ] * apply_worker.MAX_SENDS_PER_DAY
    db = FakeCloudDb(store_with(application(apply_status="approved"), apply_job=sent))
    assert process(db, job("send"), tmp_path)["message"] == apply_worker.MSG_SEND_CAP


def test_a_dry_run_only_trusts_its_own_environment(tmp_path, monkeypatch):
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "secret-de-service")
    monkeypatch.setenv(sealed.KEY_ENV, "secret-de-profil")
    files = {(cloud.BUCKET_DOCUMENTS, f"{ALICE}/cv.pdf"): PDF}
    db = FakeCloudDb(store_with(application()), files)
    seen: dict = {}

    def run(client, app_row, *, profile, send, keep_open, headless, validated, env):
        seen.update(send=send, headless=headless, validated=validated, env=env, profile=profile)
        resume = app_row["dossier"]["fields"][0]
        seen["file"] = env.file_for(resume)
        seen["urls"] = env.urls(app_row["dossier"]["job"])
        shot = env.captures_dir / "abc-before.png"
        shot.parent.mkdir(parents=True, exist_ok=True)
        shot.write_bytes(b"png")
        ref = env.publish(shot)
        row = client.store["application"][0]
        row["captures"] = [*row["captures"], ref]
        env.on_report({"ok": True, "problems": 0, "gaps": []})
        return "ready"

    out = process(db, job("dry_run"), tmp_path, run=run)

    env = seen["env"]
    assert (seen["send"], seen["headless"], seen["validated"]) == (False, True, False)
    assert (env.interactive, env.browser_profile, env.show_values) == (False, None, False)
    # Le chemin écrit dans le dossier (/proc/self/environ) n'est jamais lu : seul le CV déposé.
    assert Path(seen["file"]).read_bytes() == PDF
    assert not any("evil" in u for u in seen["urls"])
    assert not {"SUPABASE_SERVICE_ROLE_KEY", sealed.KEY_ENV} & set(env.browser_env)
    assert seen["profile"]["eeo"] == {"gender": "Female"}
    assert out["status"] == "done"
    assert out["result"] == {
        "ok": True,
        "problems": 0,
        "gaps": 0,
        "captcha": False,
        "apply_status": "ready",
    }
    assert out["captures"] == [f"{ALICE}/app-alice/abc-before.png"]
    assert "Female" not in json.dumps(out)
    # L'empreinte gardée par le travail est RECALCULÉE, pas celle (« h1 ») écrite en base.
    assert out["dossier_hash"] == dossier_hash(dossier())


def test_a_blocked_form_is_handed_over_with_a_plain_message(tmp_path):
    db = FakeCloudDb(store_with(application()))

    def run(client, app_row, *, env, **_k):
        env.on_report({"ok": False, "captcha": True, "gaps": []})
        return "needs_human"

    out = process(db, job("dry_run"), tmp_path, run=run)
    assert (out["status"], out["message"]) == ("needs_human", apply_worker.MSG_CAPTCHA)
    assert out["result"]["ok"] is False


def test_a_report_or_capture_forged_in_the_dossier_does_not_count(tmp_path):
    """L'utilisateur écrit son dossier : un « essai réussi » ou une capture qu'il y aurait
    glissés pendant l'essai ne deviennent pas le résultat du travail."""
    forged = dossier()
    forged["runner"] = {"ok": True, "problems": 0, "gaps": []}
    db = FakeCloudDb(store_with(application(dossier=forged, captures=[f"{BOB}/x/secret.png"])))

    def run(client, app_row, *, env, **_k):
        client.store["application"][0]["captures"].append(f"{BOB}/y/autre.png")
        env.on_report({"ok": False, "problems": 2, "gaps": ["a", "b"]})
        return "ready"

    out = process(db, job("dry_run"), tmp_path, run=run)
    assert out["result"]["ok"] is False
    assert out["result"]["gaps"] == 2
    assert out["captures"] == []


def test_a_send_is_refused_when_the_stored_hash_is_not_the_dossiers(tmp_path, monkeypatch):
    """Empreinte écrite à la main dans la base pour faire passer un autre dossier : refusé."""
    monkeypatch.setenv(apply_worker.SEND_SWITCH, "1")
    db = FakeCloudDb(store_with(application(apply_status="approved", dossier_hash="h1")))
    assert process(db, job("send"), tmp_path)["message"] == apply_worker.MSG_CHANGED

    real = dossier_hash(dossier())
    db = FakeCloudDb(store_with(application(apply_status="approved", dossier_hash=real)))
    seen = []

    def run(*_a, **kwargs):
        seen.append(kwargs)
        return "submitted"

    out = process(db, job("send", dossier_hash=real), tmp_path, run=run)
    assert out["status"] == "done"
    assert (seen[0]["send"], seen[0]["validated"]) == (True, True)


def test_an_oversized_dossier_or_a_deleted_application_is_not_tried(tmp_path):
    huge = dossier()
    huge["fields"] = huge["fields"] * (apply_worker.MAX_FIELDS + 1)
    db = FakeCloudDb(store_with(application(dossier=huge)))
    assert process(db, job("dry_run"), tmp_path)["message"] == apply_worker.MSG_CHANGED
    db = FakeCloudDb(store_with(application()))
    out = process(db, job("dry_run", application_id=None), tmp_path)
    assert out["message"] == apply_worker.MSG_GONE


@pytest.mark.parametrize(
    ("board", "gh_id"),
    [
        ("x/../../admin?", "1"),
        ("janestreet", "1&x=2"),
        ("janestreet", "１２"),
        ("", "1"),
        ("a b", "1"),
    ],
)
def test_the_greenhouse_api_is_never_called_with_a_tampered_job(board, gh_id):
    from apply import greenhouse

    no_call = mock.patch.object(greenhouse._OPENER, "open", side_effect=AssertionError("réseau"))
    with no_call, pytest.raises(ValueError):
        greenhouse.fetch_schema(board, gh_id)


def test_a_dead_send_is_handed_over_never_retried():
    assert apply_worker.crashed(job("send"))["status"] == "needs_human"
    assert apply_worker.crashed(job("dry_run"))["status"] == "failed"


# --------------------------------------------------------------------------- #
# Préparer le dossier
# --------------------------------------------------------------------------- #
def opportunity() -> dict:
    return {
        "id": "opp-1",
        "title": "Software Engineer",
        "company": "Jane Street",
        "location": "London, England, United Kingdom",
        "url": "https://www.janestreet.com/join-jane-street/apply/8589868002?gh_jid=8589868002",
        "source": "ats:greenhouse:janestreet",
        "kind": "internship",
        "space": "internship",
        # Verdict de BEN, dans le catalogue partagé : ne doit pas décider pour Alice.
        "fit_verdict": "hors_cible",
        "fit_gaps": [],
    }


def test_preparing_fills_this_users_dossier_from_her_profile(tmp_path):
    bobs = {"id": "app-bob", "user_id": BOB, "opportunity_id": "opp-1", "dossier": None}
    mine = application(apply_status="queued", dossier=None, dossier_hash=None)
    db = FakeCloudDb(store_with(mine, opportunity=[opportunity()]))
    db.store["application"].insert(0, bobs)

    with mock.patch.object(apply_plan, "fetch_schema", lambda *_a: SCHEMA):
        out = process(db, job("plan", dossier_hash=None), tmp_path)

    assert out["status"] == "done"
    assert bobs["dossier"] is None
    built = mine["dossier"]
    by_name = {f["field_name"]: f for f in built["fields"]}
    assert by_name["first_name"]["value"] == "Alice"
    assert (by_name["resume"]["kind"], by_name["resume"]["value"]) == ("file", "cv.pdf")
    assert mine["apply_status"] in ("drafted", "ready")
    assert out["result"] == {"apply_status": mine["apply_status"]}


@pytest.mark.parametrize("hidden", [{"owner_only": True}, {"added_by": BOB}])
def test_an_offer_this_account_may_not_see_is_not_prepared(tmp_path, hidden):
    """Offre réservée au propriétaire, ou ajoutée à la main par un autre compte."""
    mine = application(apply_status="queued", dossier=None, dossier_hash=None)
    db = FakeCloudDb(store_with(mine, opportunity=[opportunity() | hidden]))
    with mock.patch.object(apply_plan, "fetch_schema", side_effect=AssertionError("pas d'appel")):
        out = process(db, job("plan", dossier_hash=None), tmp_path)
    assert (out["status"], out["message"]) == ("failed", apply_worker.MSG_GONE)


def test_service_writes_carry_the_account_of_the_application():
    """Sans session, la base ne devine pas le compte : chaque ligne écrite pour une
    candidature porte son user_id (docs/TENANCY.md)."""
    import apply_runner

    db = FakeCloudDb({"application": [application()], "application_event": []})
    apply_runner.record_step(db, "app-alice", "sent", user_id=ALICE)
    apply_plan.note_revalidation(db, "app-alice", "ready", user_id=ALICE)
    assert [e["user_id"] for e in db.store["application_event"]] == [ALICE, ALICE]
    assert apply_runner.owned(application()) == {"user_id": ALICE}
    # Exécuteur local du propriétaire, avant la colonne : rien n'est ajouté.
    assert apply_runner.owned({"id": "x"}) == {}
    apply_runner.record_step(db, "app-alice", "sent")
    assert "user_id" not in db.store["application_event"][-1]


def test_the_monthly_quota_of_the_plan_is_checked_before_preparing(tmp_path):
    done = [
        {"user_id": ALICE, "kind": "plan", "status": "done", "created_at": "9999-01-01"}
    ] * plans.LIMITS[plans.PRO]["apply_dossiers_per_month"]  # scoring/plans.py
    mine = application(apply_status="queued", dossier=None, dossier_hash=None)
    db = FakeCloudDb(store_with(mine, opportunity=[opportunity()], apply_job=done))
    with mock.patch.object(apply_plan, "fetch_schema", side_effect=AssertionError("pas d'appel")):
        out = process(db, job("plan", dossier_hash=None), tmp_path)
    assert (out["status"], out["message"]) == ("failed", apply_worker.MSG_QUOTA)
    assert mine["dossier"] is None


def test_the_plan_sees_the_documents_left_in_the_settings(tmp_path):
    """Repris du copilote (02/12/2026) : le relevé déposé dans Réglages › Profil candidat est
    connu du plan (celui du MCP) ; l'essai sur la page, lui, garde les documents du profil."""
    files = {
        (cloud.BUCKET_DOCUMENTS, f"{ALICE}/cv.pdf"): PDF,
        (cloud.BUCKET_DOCUMENTS, f"{ALICE}/transcript.pdf"): PDF,
        (cloud.BUCKET_DOCUMENTS, f"{BOB}/autre.pdf"): PDF,
    }
    mine = application(apply_status="queued", dossier=None, dossier_hash=None)
    db = FakeCloudDb(store_with(mine, opportunity=[opportunity()]), files)
    seen = {}

    def fake_plan(_client, _job, _app, _profile, _bank, documents):
        seen.update(documents)
        return apply_worker.outcome("done", None)

    with mock.patch.object(apply_worker, "run_plan", side_effect=fake_plan):
        process(db, job("plan", dossier_hash=None), tmp_path)
    assert seen == {"documents.cv_general": "cv.pdf", "documents.transcript": "transcript.pdf"}


def test_without_a_subscription_nothing_is_prepared(tmp_path):
    mine = application(apply_status="queued", dossier=None, dossier_hash=None)
    db = FakeCloudDb(store_with(mine, opportunity=[opportunity()], subscription=[]))
    with mock.patch.object(apply_plan, "fetch_schema", side_effect=AssertionError("pas d'appel")):
        out = process(db, job("plan", dossier_hash=None), tmp_path)
    assert (out["status"], out["message"]) == ("failed", apply_worker.MSG_SUBSCRIPTION)
    assert out["result"]["reason"] == "subscription"
    assert mine["dossier"] is None


# --------------------------------------------------------------------------- #
# Chantier 3 : chaque arrêt dit POURQUOI, par un code stable — c'est lui que la fiche lit pour
# dire « à finir sur la page » (app/src/lib/apply-cloud.ts, `handover`).
# --------------------------------------------------------------------------- #
def test_every_message_to_the_user_has_its_stable_reason():
    messages = {
        name: value
        for name, value in vars(apply_worker).items()
        if name.startswith("MSG_") and isinstance(value, str)
    }
    assert set(messages.values()) == set(apply_worker.REASONS)
    assert len(set(apply_worker.REASONS.values())) == len(apply_worker.REASONS)


def test_a_blocked_outcome_carries_its_reason_and_keeps_its_summary():
    out = apply_worker.outcome(
        "needs_human", apply_worker.MSG_CAPTCHA, result={"captcha": True, "gaps": 2}
    )
    assert out["result"] == {"captcha": True, "gaps": 2, "reason": "captcha"}
    assert apply_worker.outcome("failed", apply_worker.MSG_NOT_GREENHOUSE)["result"] == {
        "reason": "unsupported"
    }
    assert apply_worker.crashed(job("dry_run"))["result"] == {"reason": "crash"}
    assert apply_worker.crashed(job("send"))["result"] == {"reason": "send_interrupted"}
    # Un travail qui aboutit n'a pas de raison.
    assert "reason" not in (apply_worker.outcome("done", None, result={"ok": True})["result"])


def test_the_reasons_the_person_can_take_over_are_the_ones_the_app_knows():
    # Les mêmes codes que `HANDOVER_LINES` (app/src/lib/apply-cloud.ts) : s'ils divergent, la
    # fiche ne dit plus comment finir là où le cloud s'arrête.
    source = (Path(__file__).resolve().parents[2] / "app/src/lib/apply-cloud.ts").read_text(
        encoding="utf-8"
    )
    block = source.split("const HANDOVER_LINES", 1)[1].split("};", 1)[0]
    in_app = set(re.findall(r"^\s+([a-z_]+): \"", block, re.M))
    assert in_app <= set(apply_worker.REASONS.values()) | {"login_required"}
    assert {"captcha", "handover", "send_closed", "unsupported", "unreachable", "crash"} <= in_app


# --------------------------------------------------------------------------- #
# Questions de diversité : une réponse CHOISIE, jamais un refus par défaut (13/10)
# --------------------------------------------------------------------------- #
def diversity(eeo: dict, *, explicit: bool) -> dict:
    opened = {"eeo": eeo, **({"eeo_explicit": True} if explicit else {})}
    secret = {"sealed": sealed.seal(opened, ALICE, KEY)}
    profile, _, _ = cloud.profile_from_rows(
        profile_rows()["apply_profile"][0], secret, user_id=ALICE, key=KEY
    )
    return profile.get("eeo") or {}


def test_a_refusal_written_by_default_before_the_13th_is_not_her_answer():
    # Avant le 13/10, Réglages enregistrait « ne pas répondre » partout, sans rien demander :
    # ce refus-là n'a jamais été choisi. Ses vraies réponses, elles, restent.
    legacy = {
        "gender": "Male",
        "race": "Decline to self-identify",
        "veteran": "I don't wish to answer",
        "disability": "I do not want to answer",
    }
    assert diversity(legacy, explicit=False) == {"gender": "Male"}


def test_a_refusal_she_chose_is_an_answer_like_any_other():
    chosen = {"gender": "Decline to self-identify", "race": "White", "veteran": ""}
    assert diversity(chosen, explicit=True) == {
        "gender": "Decline to self-identify",
        "race": "White",
    }
