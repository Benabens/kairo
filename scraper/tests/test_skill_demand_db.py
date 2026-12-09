"""Tests SQL des Compétences demandées (242, 243 ; `docs/plans/competences-demandees.md`) :
les Offres du rôle d'une Fiche cible, les compétences qu'elles nomment (une fois par offre), les
Compétences acquises et la Prochaine compétence.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_skill_demand_db.py -q

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from tests.pgtenancy import add_offer, as_admin, as_owner, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
SQL = Path(__file__).resolve().parents[2] / "supabase"
MIGRATION = SQL / "migrations/242_skill_demand.sql"
ROLLBACK = SQL / "rollback/242_skill_demand_down.sql"
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


@pytest.fixture
def cur(db):
    c = db.cursor()
    as_admin(c)
    # Le catalogue de répétition peut porter des offres d'autres tests : on part de zéro.
    c.execute("delete from public.opportunity where true")
    return c


@pytest.fixture
def people(cur) -> tuple[str, str]:
    return make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")


def demand(cur, role: str, post: str | None = None) -> dict:
    cur.execute("select public.skill_demand(%s, %s)", (role, post))
    return cur.fetchone()[0]


def offers_of(cur, role: str, skill: str | None = None, limit: int = 20) -> dict:
    cur.execute("select public.skill_demand_offers(%s, %s, %s)", (role, skill, limit))
    return cur.fetchone()[0]


def counts(result: dict) -> dict[str, int]:
    return {s["key"]: s["offers"] for s in result["skills"]}


def test_une_offre_du_role_compte_chaque_competence_une_fois(cur, people):
    alice, _ = people
    add_offer(
        cur,
        "AI Engineer",
        description="Python, Python and more Python. LLMs, RAG pipelines, Kubernetes (k8s).",
    )
    add_offer(cur, "Senior AI Engineer", description="We use Python and large language models.")
    as_user(cur, alice)
    got = demand(cur, "AI Engineer")
    assert got["offers"] == 2
    c = counts(got)
    assert c["python"] == 2
    assert c["llm"] == 2
    assert c["rag"] == 1
    assert c["kubernetes"] == 1
    assert [s["key"] for s in got["skills"]][:2] == ["llm", "python"]


def test_la_regle_du_role_lit_le_titre_comme_le_role(cur, people):
    alice, _ = people
    for t in (
        "Artificial Intelligence Engineering Intern",
        "Ingénieur IA (stage)",
        "AI/ML Engineer",
        "Engineer, AI Platform",
        "AI Engineers - New Grad 2026",
    ):
        add_offer(cur, t, description="Python")
    for t in (
        "Machine Learning Engineer",
        "AI Researcher",
        "Software Engineer",
        "Maintenance Engineer, Brailing",
    ):
        add_offer(cur, t, description="Python")
    as_user(cur, alice)
    got = demand(cur, "AI Engineer 2026")
    assert got["offers"] == 5
    assert got["words"] == ["AI", "Engineer"]
    assert offers_of(cur, "AI Engineer")["total"] == 5


def test_machine_learning_et_ml_sont_le_meme_mot(cur, people):
    alice, _ = people
    add_offer(cur, "ML Engineer Intern", description="PyTorch")
    add_offer(cur, "Machine-Learning Engineers", description="PyTorch")
    add_offer(cur, "Data Engineer", description="PyTorch")
    as_user(cur, alice)
    got = demand(cur, "Stage Machine Learning Engineer")
    assert got["offers"] == 2
    assert got["words"] == ["Machine", "Learning", "Engineer"]


def test_un_role_sans_mot_utile_ne_designe_aucune_offre(cur, people):
    alice, _ = people
    add_offer(cur, "Intern 2026", description="Python")
    as_user(cur, alice)
    got = demand(cur, "Stage 2026")
    assert got["offers"] == 0
    assert got["skills"] == []
    assert got["words"] == []


def test_seules_comptent_les_offres_que_le_compte_voit_ouvertes_et_sans_doublon(cur, people):
    alice, bob = people
    seen = add_offer(cur, "AI Engineer", description="Python")
    add_offer(cur, "AI Engineer", description="Rust", owner_only=True)
    add_offer(cur, "AI Engineer", description="Golang", added_by=bob)
    add_offer(
        cur, "AI Engineer", description="Scala", expired_at="2026-11-01", expired_reason="api_gone"
    )
    add_offer(cur, "AI Engineer", description="Kotlin", duplicate_of=seen)
    as_user(cur, alice)
    assert counts(demand(cur, "AI Engineer")) == {"python": 1}
    as_user(cur, bob)
    assert counts(demand(cur, "AI Engineer")) == {"python": 1, "go": 1}
    as_owner(cur)
    assert counts(demand(cur, "AI Engineer")) == {"python": 1, "rust": 1}


def course(cur, subject: str, label: str, body: str = "") -> None:
    cur.execute(
        "insert into public.subject_course (subject, label, body) values (%s, %s, %s)",
        (subject, label, body),
    )


def cv(cur, text: str, kind: str = "bullet", retired: bool = False) -> str:
    cur.execute(
        "insert into public.cv_line (position, kind, text, retired_at) values "
        "((select coalesce(max(position), 0) + 1 from public.cv_line), %s, %s, "
        "case when %s then now() end) returning id",
        (kind, text, retired),
    )
    return str(cur.fetchone()[0])


def test_la_prochaine_competence_est_la_plus_demandee_non_acquise(cur, people):
    alice, bob = people
    add_offer(cur, "AI Engineer", description="Python, RAG, LLM, Docker")
    add_offer(cur, "AI Engineer", description="Python, RAG, LLM")
    add_offer(cur, "AI Engineer", description="Python, LLM")
    as_user(cur, alice)
    course(cur, "python", "Python", body="Mes notes sur les décorateurs.")
    course(cur, "docker", "Docker")  # sans contenu : pas acquise
    cv(cur, "Built a RAG assistant with LangChain")
    cv(cur, "Kubernetes on weekends", retired=True)  # ligne retirée : ne compte pas
    got = demand(cur, "AI Engineer")
    assert got["held"] == {"python": "competences", "rag": "cv"}
    assert got["next"] == {
        "key": "llm",
        "label": "LLM",
        "offers": 3,
        "priority": None,
        "basis": "offers",
    }
    by = {s["key"]: s for s in got["skills"]}
    assert by["python"]["held"] == "competences"
    assert by["docker"]["held"] is None
    # Bob n'a rien : sa prochaine compétence est la plus demandée ; il ne voit rien d'Alice.
    as_user(cur, bob)
    got = demand(cur, "AI Engineer")
    assert got["held"] == {}
    assert got["next"]["key"] in ("llm", "python")
    assert got["next"]["offers"] == 3


def test_un_ajout_ou_une_ligne_de_cv_reliee_donne_du_contenu_a_un_sujet(cur, people):
    alice, _ = people
    add_offer(cur, "AI Engineer", description="PyTorch, CUDA")
    as_user(cur, alice)
    course(cur, "pytorch", "PyTorch")
    cur.execute(
        "insert into public.subject_course_entry (subject, body) "
        "values ('pytorch', 'Un MLP à la main.')"
    )
    course(cur, "cuda", "CUDA")
    line = cv(cur, "Teaching assistant, MATH-111")
    cur.execute(
        "insert into public.subject_cv_line (subject, cv_line_id) values ('cuda', %s)", (line,)
    )
    assert demand(cur, "AI Engineer")["held"] == {"cuda": "competences", "pytorch": "competences"}


def fiche(cur, role: str, skills: list[str], priority: dict[str, str]) -> str:
    cur.execute(
        "insert into public.skill_post (summary, skills, role, skill_priority) "
        "values (%s, %s, %s, %s) returning id",
        (f"Devenir {role}", skills, role, json.dumps(priority)),
    )
    return str(cur.fetchone()[0])


def test_a_egalite_la_priorite_de_la_fiche_departage(cur, people):
    alice, bob = people
    add_offer(cur, "AI Engineer", description="Docker and Kubernetes")
    as_user(cur, alice)
    post = fiche(cur, "AI Engineer", ["k8s", "Docker"], {"k8s": "core", "Docker": "bonus"})
    got = demand(cur, "AI Engineer", post)
    assert got["next"]["key"] == "kubernetes"
    assert got["next"]["priority"] == "core"
    assert [s["key"] for s in got["skills"]] == ["kubernetes", "docker"]
    # La fiche d'un autre compte ne prête pas ses priorités.
    as_user(cur, bob)
    assert demand(cur, "AI Engineer", post)["next"]["key"] == "docker"


def test_la_fiche_passe_avant_une_competence_generique_plus_demandee(cur, people):
    alice, _ = people
    for _ in range(3):
        add_offer(cur, "AI Engineer", description="Git, Agile, Python")
    add_offer(cur, "AI Engineer", description="Git, RAG")
    as_user(cur, alice)
    post = fiche(cur, "AI Engineer", ["RAG"], {"RAG": "useful"})
    got = demand(cur, "AI Engineer", post)
    # Git est cité 4 fois, RAG une seule : la feuille de route de la personne passe d'abord.
    assert got["next"] == {
        "key": "rag",
        "label": "RAG",
        "offers": 1,
        "priority": "useful",
        "basis": "offers",
    }
    # Sans fiche, la plus demandée.
    assert demand(cur, "AI Engineer")["next"]["key"] == "git"


def test_un_sujet_nomme_par_sa_seule_cle_est_acquis(cur, people):
    alice, _ = people
    add_offer(cur, "Backend Engineer", description="We use Golang and Apache Spark.")
    as_user(cur, alice)
    # « Go » et « Spark » seuls : leurs motifs ne les lisent qu'en contexte dans une annonce.
    course(cur, "go", "Go", body="Goroutines, canaux.")
    course(cur, "spark", "Spark", body="RDD, DataFrame.")
    got = demand(cur, "Backend Engineer")
    assert {s["key"]: s["held"] for s in got["skills"]} == {
        "go": "competences",
        "spark": "competences",
    }
    assert got["next"] is None


def test_react_le_framework_et_non_le_verbe(cur, people):
    alice, _ = people
    for d in (
        "You will react to incidents quickly.",
        "Frontend in React, TypeScript and Next.js.",
        "Experience with React and Vue.",
        "React Native or Flutter.",
        "Our stack: TypeScript/React.",
    ):
        add_offer(cur, "Frontend Engineer", description=d)
    as_user(cur, alice)
    assert counts(demand(cur, "Frontend Engineer"))["react"] == 3


def test_sans_offre_du_role_la_fiche_donne_la_prochaine_competence(cur, people):
    alice, _ = people
    as_user(cur, alice)
    course(cur, "python", "Python", body="ok")
    post = fiche(
        cur,
        "Forward Deployed Engineer",
        ["Python", "LLMs", "Terraform"],
        {"Python": "core", "LLMs": "core", "Terraform": "useful"},
    )
    got = demand(cur, "Forward Deployed Engineer", post)
    assert got["offers"] == 0
    assert got["next"] == {
        "key": "llm",
        "label": "LLM",
        "offers": 0,
        "priority": "core",
        "basis": "fiche",
    }
    assert got["held"] == {"python": "competences"}


def test_un_compte_sans_acces_est_refuse(db, cur, people):
    import psycopg

    alice, _ = people
    with pytest.raises(psycopg.Error, match="compte requis"), db.transaction():
        c = db.cursor()
        c.execute("reset role")
        c.execute("select set_config('request.jwt.claims', '{\"role\": \"authenticated\"}', true)")
        c.execute("set local role authenticated")
        demand(c, "AI Engineer")
    # Paywall allumé, sans abonnement : refusé (comme la RLS de ses tables) ; le propriétaire passe.
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true where true")
    with pytest.raises(psycopg.Error, match="abonnement requis"), db.transaction():
        c = db.cursor()
        as_user(c, alice)
        demand(c, "AI Engineer")
    with pytest.raises(psycopg.Error, match="abonnement requis"), db.transaction():
        c = db.cursor()
        as_user(c, alice)
        offers_of(c, "AI Engineer")
    as_owner(cur)
    assert demand(cur, "AI Engineer")["offers"] == 0


def test_les_offres_d_une_competence_les_plus_recentes_d_abord(cur, people):
    alice, _ = people
    old = add_offer(cur, "AI Engineer", company="Old", description="RAG", posted_at="2026-10-01")
    new = add_offer(
        cur, "AI Engineer", company="New", description="RAG and Python", posted_at="2026-12-01"
    )
    add_offer(cur, "AI Engineer", company="Other", description="Python", posted_at="2026-12-05")
    as_user(cur, alice)
    got = offers_of(cur, "AI Engineer", "rag")
    assert got["total"] == 2
    assert [o["id"] for o in got["offers"]] == [new, old]
    assert got["offers"][0]["company"] == "New"
    assert offers_of(cur, "AI Engineer", "rag", 1)["offers"][0]["id"] == new
    assert offers_of(cur, "AI Engineer", None)["total"] == 3


def test_la_table_des_lectures_n_est_lisible_par_aucun_compte(db, cur, people):
    import psycopg

    alice, _ = people
    add_offer(cur, "AI Engineer", description="Python", owner_only=True)
    with pytest.raises(psycopg.Error, match="permission denied"), db.transaction():
        c = db.cursor()
        as_user(c, alice)
        c.execute("select * from kairo_private.opportunity_skill")
    with pytest.raises(psycopg.Error, match="permission denied"), db.transaction():
        c = db.cursor()
        as_user(c, alice)
        c.execute("select public.opportunity_skill_refresh(10)")


def test_le_texte_change_est_relu_et_le_rattrapage_lit_ce_qui_manque(cur, people):
    alice, _ = people
    opp = add_offer(cur, "AI Engineer", description="Python")
    cur.execute("update public.opportunity set description = 'Rust only' where id = %s", (opp,))
    as_user(cur, alice)
    assert counts(demand(cur, "AI Engineer")) == {"rust": 1}
    # Lecture perdue (offres d'avant la 242) puis vocabulaire changé : le rattrapage relit tout.
    as_admin(cur)
    cur.execute("delete from kairo_private.opportunity_skill where opportunity_id = %s", (opp,))
    as_service(cur)
    cur.execute("select public.opportunity_skill_refresh(100)")
    assert cur.fetchone()[0] == 1
    cur.execute("select public.opportunity_skill_refresh(100)")
    assert cur.fetchone()[0] == 0
    as_admin(cur)
    cur.execute("update public.job_skill set pattern = 'rust|ferris' where key = 'rust'")
    as_service(cur)
    cur.execute("select public.opportunity_skill_refresh(100)")
    assert cur.fetchone()[0] == 1


def test_le_retour_arriere_retire_tout_puis_la_242_se_rejoue(cur, people):
    alice, _ = people
    add_offer(cur, "AI Engineer", description="Python")
    cur.execute(ROLLBACK.read_text(encoding="utf-8"))
    cur.execute(
        "select to_regclass('kairo_private.opportunity_skill'), to_regclass('public.job_skill')"
    )
    assert cur.fetchone() == (None, None)
    cur.execute("select count(*) from pg_proc where proname like 'skill_demand%%'")
    assert cur.fetchone()[0] == 0
    # L'ingestion continue sans la 242 (plus de déclencheur).
    add_offer(cur, "AI Engineer", description="Rust")
    cur.execute(MIGRATION.read_text(encoding="utf-8"))
    cur.execute(MIGRATION.read_text(encoding="utf-8"))  # rejouable
    as_service(cur)
    cur.execute("select public.opportunity_skill_refresh(100)")
    assert cur.fetchone()[0] == 2
    as_user(cur, alice)
    assert counts(demand(cur, "AI Engineer")) == {"python": 1, "rust": 1}


def test_une_offre_effacee_emporte_sa_lecture_sans_cle_etrangere(cur):
    opp = add_offer(cur, "AI Engineer", description="Python")
    # La sauvegarde légère garde toute offre visée par une clé étrangère (scripts/backup/scope.sql).
    cur.execute(
        "select count(*) from pg_constraint where contype = 'f' "
        "and confrelid = 'public.opportunity'::regclass "
        "and conrelid = 'kairo_private.opportunity_skill'::regclass"
    )
    assert cur.fetchone()[0] == 0
    cur.execute("delete from public.opportunity where id = %s", (opp,))
    cur.execute(
        "select count(*) from kairo_private.opportunity_skill where opportunity_id = %s", (opp,)
    )
    assert cur.fetchone()[0] == 0


def test_un_libelle_exact_du_dictionnaire_ne_vise_que_sa_competence(cur, people):
    """243 : « API de LLM (OpenAI, Anthropic…) » est le libellé exact de `llm-apis` ; le
    dictionnaire y lit aussi « api », « openai »… Priorité et acquis ne vont qu'à `llm-apis`."""
    alice, _ = people
    add_offer(cur, "AI Engineer", description="REST APIs, OpenAI and Anthropic APIs.")
    as_user(cur, alice)
    post = fiche(
        cur,
        "AI Engineer",
        ["API de LLM (OpenAI, Anthropic…)", "API / REST"],
        {"API de LLM (OpenAI, Anthropic…)": "core", "API / REST": "useful"},
    )
    course(cur, "llm-apis", "API de LLM (OpenAI, Anthropic…)", body="Appels à Claude et GPT.")
    got = demand(cur, "AI Engineer", post)
    by = {s["key"]: s for s in got["skills"]}
    assert by["api"]["priority"] == "useful"
    assert by["llm-apis"]["priority"] == "core"
    assert got["held"] == {"llm-apis": "competences"}
    # Un nom qui n'est ni une clé ni un libellé reste lu par le dictionnaire.
    as_user(cur, alice)
    post2 = fiche(cur, "AI Engineer", ["Kubernetes et Docker"], {"Kubernetes et Docker": "bonus"})
    assert {s["key"]: s["priority"] for s in demand(cur, "AI Engineer", post2)["skills"]}[
        "api"
    ] is None
