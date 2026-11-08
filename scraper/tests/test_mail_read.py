"""La lecture d'un message de recruteur : le modèle dit ce qu'il comprend et recopie des mots ;
le code vérifie chaque mot recopié dans le message et calcule dates et durées.

Règles du dépôt : citation vérifiée sinon jetée ; jamais une date devinée ; le contenu d'un
message est une donnée non fiable (aucune consigne suivie, aucun lien suivi) ; rien du corps
ne part en base, seulement la citation.
"""

from __future__ import annotations

import json
from datetime import UTC, date, datetime

import pytest

from mail import read
from mail.attach import Attachment
from mail.message import Message
from mail.record import payload
from scoring import llm
from scoring.backends import Completion

RECEIVED = datetime(2026, 10, 20, 8, 0, tzinfo=UTC)
JANE = Attachment(application_id="a-jane", candidates=("a-jane",), company="Jane Street")

REJECTION_TEXT = (
    "Dear candidate,\n\nThank you for your interest in Jane Street. After careful consideration, "
    "we have decided not to move forward with your application at this time.\n\nBest,\nJane Street "
    "Recruiting"
)


def msg(
    text: str = REJECTION_TEXT,
    *,
    subject: str = "Your application to Jane Street",
    sender: str = "recruiting@janestreet.com",
    links: tuple[str, ...] = (),
    authenticated: bool | None = True,
) -> Message:
    return Message(
        channel="gmail",
        message_id="<abc@janestreet.com>",
        received_at=RECEIVED,
        sender=sender,
        display_name="Jane Street Recruiting",
        subject=subject,
        text=text,
        links=links,
        authenticated=authenticated,
    )


class FakeModel(llm.LLMClient):
    def __init__(self, answer: object):
        super().__init__(model="claude-haiku-5-5")
        self.answer = answer
        self.seen: list[tuple[str, str]] = []
        self.schemas: list[dict | None] = []

    def _call(self, system: str, user: str, max_out: int, schema: dict | None) -> Completion:
        self.seen.append((system, user))
        self.schemas.append(schema)
        text = self.answer if isinstance(self.answer, str) else json.dumps(self.answer)
        return Completion(text=text, input_tokens=900, output_tokens=80)


def answer(**over) -> dict:
    return {
        "reading": "rejection",
        "quote": "we have decided not to move forward with your application",
        "when": None,
        "deadline": None,
        "duration": None,
        "link": None,
        **over,
    }


def test_un_refus_cite_mot_pour_mot_est_sur():
    got = read.read(FakeModel(answer()), msg(), JANE)
    assert (got.reading, got.step, got.sure, got.why) == ("rejection", "rejected", True, None)
    assert got.quote == "we have decided not to move forward with your application"


def test_keep_track_of_your_application_n_est_jamais_un_accuse():
    text = "Keep track of your application. We received your application earlier."
    got = read.read(
        FakeModel(answer(reading="ack", quote="We received your application earlier.")),
        msg(text, subject="Keep track of your application", sender="jobs@mail.amazon.jobs"),
        JANE,
    )
    assert (got.reading, got.quote, got.step) == ("other", None, None)


def test_amazon_candidature_incomplete_est_un_signal_deterministe():
    subject = "Your Amazon job application is incomplete!"
    got = read.read(
        FakeModel(answer(reading="other", quote=None)),
        msg(
            "Finish it from your candidate account.",
            subject=subject,
            sender="jobs@mail.amazon.jobs",
        ),
        JANE,
    )
    assert (got.reading, got.quote, got.step, got.sure) == ("ack", subject, "sent", True)


@pytest.mark.parametrize(
    "subject",
    [
        "Votre candidature est incomplète",
        "Ihre Bewerbung ist unvollständig",
        "Su solicitud está incompleta",
        "La tua candidatura è incompleta",
        "Je sollicitatie is onvolledig",
        "A sua candidatura está incompleta",
    ],
)
def test_une_candidature_incomplete_est_reconnue_dans_les_langues_du_courrier(subject):
    assert read.incomplete_application(subject)


def test_une_citation_introuvable_laisse_la_lecture_a_verifier():
    """Brief du 20/10 : « avec citation vérifiée — sinon à vérifier »."""
    got = read.read(
        FakeModel(answer(quote="we regret to inform you that you were not selected")), msg(), JANE
    )
    assert (got.reading, got.quote, got.step) == ("rejection", None, "rejected")
    assert (got.sure, got.why) == (False, "reading")


def test_la_citation_se_retrouve_aux_espaces_et_guillemets_pres():
    text = "We’ve decided   not to move\nforward with your application."
    got = read.read(
        FakeModel(answer(quote="We've decided not to move forward with your application")),
        msg(text),
        JANE,
    )
    assert got.reading == "rejection" and got.sure


def test_une_citation_qui_ne_dit_pas_la_lecture_n_est_pas_sure():
    got = read.read(
        FakeModel(answer(quote="Thank you for your interest in Jane Street")), msg(), JANE
    )
    assert (got.reading, got.sure, got.why) == ("rejection", False, "reading")


def test_un_expediteur_non_authentifie_attend_la_personne():
    got = read.read(FakeModel(answer()), msg(authenticated=False), JANE)
    assert (got.sure, got.why) == (False, "sender")
    got = read.read(FakeModel(answer()), msg(authenticated=None), JANE)
    assert (got.sure, got.why) == (False, "sender")


OA_TEXT = (
    "Hi,\nJane Street would like to invite you to complete an online assessment on HackerRank. "
    "The test takes 70 minutes. Please complete it within 5 days using this link: "
    "https://www.hackerrank.com/tests/abc123/login?b=x\nGood luck!"
)


def test_un_test_en_ligne_avec_echeance_duree_plateforme_et_lien():
    got = read.read(
        FakeModel(
            answer(
                reading="assessment",
                quote="complete an online assessment on HackerRank",
                deadline="within 5 days",
                duration="70 minutes",
                link="https://www.hackerrank.com/tests/abc123/login?b=x",
            )
        ),
        msg(OA_TEXT, links=("https://www.hackerrank.com/tests/abc123/login?b=x",)),
        JANE,
    )
    assert (got.reading, got.step, got.sure, got.in_process) == ("assessment", "oa", True, True)
    assert (got.due_day, got.due_at) == (date(2026, 10, 25), None)
    assert (got.duration_min, got.platform) == (70, "HackerRank")
    assert got.link == "https://www.hackerrank.com/tests/abc123/login?b=x"


def test_des_mots_ou_un_lien_que_le_message_ne_contient_pas_sont_jetes():
    got = read.read(
        FakeModel(
            answer(
                reading="assessment",
                quote="complete an online assessment on HackerRank",
                deadline="by October 30",
                duration="90 minutes",
                link="https://evil.example/phish",
            )
        ),
        msg(OA_TEXT),
        JANE,
    )
    assert got.reading == "assessment" and got.sure
    assert (got.due_day, got.duration_min, got.link) == (None, None, None)


def test_un_lien_non_https_n_est_jamais_garde():
    text = OA_TEXT.replace("https://www.hackerrank.com", "http://www.hackerrank.com")
    got = read.read(
        FakeModel(
            answer(
                reading="assessment",
                quote="complete an online assessment on HackerRank",
                link="http://www.hackerrank.com/tests/abc123/login?b=x",
            )
        ),
        msg(text),
        JANE,
    )
    assert got.link is None


def test_un_entretien_technique_fixe():
    text = "We'd like to invite you to a technical interview on Thursday, October 22 at 2:30 PM."
    got = read.read(
        FakeModel(
            answer(
                reading="interview",
                quote="We'd like to invite you to a technical interview",
                when="Thursday, October 22 at 2:30 PM",
            )
        ),
        msg(text),
        JANE,
    )
    assert (got.step, got.step_day) == ("tech_interview", date(2026, 10, 22))
    assert got.step_at == datetime(2026, 10, 22, 12, 30, tzinfo=UTC)
    assert got.in_process


@pytest.mark.parametrize(
    ("quote", "step"),
    [
        ("We would like to invite you to a phone screen", "phone_screen"),
        ("you have been invited to our Superday", "final_round"),
        ("we would like to schedule an interview with you", "replied"),
    ],
)
def test_le_type_d_entretien_se_lit_dans_la_citation(quote, step):
    got = read.read(
        FakeModel(answer(reading="interview", quote=quote)), msg(f"Hello, {quote}."), JANE
    )
    assert got.step == step


def test_une_reponse_inconnue_ou_illisible_est_une_erreur():
    with pytest.raises(ValueError):
        read.read(FakeModel(answer(reading="spam")), msg(), JANE)
    with pytest.raises(ValueError):
        read.read(FakeModel("pas du json"), msg(), JANE)
    got = read.read(FakeModel("```json\n" + json.dumps(answer()) + "\n```"), msg(), JANE)
    assert got.reading == "rejection"


def test_le_message_est_une_donnee_bornee_et_l_adresse_ne_part_pas():
    model = FakeModel(answer())
    long_text = REJECTION_TEXT + "\n" + ("x" * 50_000)
    read.read(model, msg(long_text), JANE)
    system, user = model.seen[0]
    assert "non fiable" in system.lower() and "aucune instruction" in system.lower()
    assert len(user) < read.MAX_TEXT + 1500
    assert "recruiting@janestreet.com" not in user and "janestreet.com" in user
    assert model.schemas[0] == read.SCHEMA


def test_ce_qui_part_en_base_n_a_pas_le_corps():
    m = msg()
    got = read.read(FakeModel(answer()), m, JANE)
    row = payload(m, JANE, got)
    assert row["message_key"] == m.key and len(row["message_key"]) == 64
    assert row["sender_domain"] == "janestreet.com"
    assert row["application_id"] == "a-jane" and row["candidates"] == ["a-jane"]
    blob = json.dumps(row)
    assert "careful consideration" not in blob and "recruiting@" not in blob
    assert set(row) <= {
        "channel",
        "message_key",
        "received_at",
        "sender_domain",
        "subject",
        "reading",
        "quote",
        "application_id",
        "candidates",
        "step",
        "step_day",
        "step_at",
        "due_day",
        "due_at",
        "duration_min",
        "platform",
        "link",
        "in_process",
        "sure",
        "why",
        "sender_proof",
    }


def test_l_echeance_va_au_jour_du_compte():
    """Une heure écrite dans un autre fuseau : le jour de l'échéance est celui du compte
    (convention de la table `echeance`, migration 160)."""
    text = "Please complete the coding challenge by October 25 at 11:59 PM EST."
    got = read.read(
        FakeModel(
            answer(
                reading="assessment",
                quote="Please complete the coding challenge",
                deadline="by October 25 at 11:59 PM EST",
            )
        ),
        msg(text),
        JANE,
    )
    assert got.due_at == datetime(2026, 10, 26, 3, 59, tzinfo=UTC)
    assert got.due_day == date(2026, 10, 26)  # 04:59 à Zurich


@pytest.mark.parametrize(
    "sentence",
    [
        "Thank you for completing the Optiver online assessment.",
        "Thanks for taking our HackerRank test, we will review your results.",
        "You have successfully completed the assessment.",
        "We have received your completed assessment.",
        "Merci d'avoir passé notre test technique.",
    ],
)
def test_un_remerciement_apres_le_test_n_est_pas_une_invitation(sentence):
    # Lu « assessment », il poserait un second test sans date (28/10) : c'est « other ».
    got = read.read(
        FakeModel(answer(reading="assessment", quote=sentence)),
        msg(f"Hi,\n{sentence}\nBest,", subject="Thank You from Optiver"),
        JANE,
    )
    assert (got.reading, got.step, got.due_day) == ("other", None, None)


def test_un_merci_qui_invite_au_test_suivant_reste_une_invitation():
    sentence = (
        "Thank you for completing the first assessment, please complete the second test "
        "within 5 days."
    )
    got = read.read(
        FakeModel(answer(reading="assessment", quote=sentence, deadline="within 5 days")),
        msg(f"Hi,\n{sentence}", subject="Thank you for completing the assessment"),
        JANE,
    )
    assert (got.reading, got.step, got.due_day) == ("assessment", "oa", date(2026, 10, 25))
