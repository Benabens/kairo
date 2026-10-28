"""Les candidatures TROUVÉES dans les e-mails (migration 176) : quel message part au modèle,
l'employeur et l'intitulé recopiés retrouvés mot pour mot (sinon jetés, jamais la plateforme),
la preuve de l'employeur, l'offre du catalogue seulement si l'annonce est prouvée.

Messages inventés (aucun vrai e-mail) ; employeurs fictifs.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime

import pytest

from mail import found, proof, read
from mail.message import Message
from mail.record import found_payload
from scoring import llm
from scoring.backends import Completion

RECEIVED = datetime(2026, 7, 14, 9, 30, tzinfo=UTC)

ACK_TEXT = (
    "Hi Benjamin,\n\nThank you for applying to the Quant Research Intern (Summer 2027) role at "
    "Nordlys Capital. We have received your application and our team will review it.\n\n"
    "Nordlys Capital Recruiting\n\nPowered by Greenhouse"
)


def msg(
    text: str = ACK_TEXT,
    *,
    subject: str = "Thank you for applying to Nordlys Capital",
    sender: str = "no-reply@us.greenhouse-mail.io",
    display: str = "Nordlys Capital Recruiting",
    links: tuple[str, ...] = (),
    authenticated: bool | None = True,
) -> Message:
    return Message(
        channel="gmail",
        message_id="<ack-1@greenhouse-mail.io>",
        received_at=RECEIVED,
        sender=sender,
        display_name=display,
        subject=subject,
        text=text,
        links=links,
        authenticated=authenticated,
    )


# ---------------------------------------------------------------------------------------------
# Quel message part au modèle
# ---------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("sender", "subject", "expected"),
    [
        ("no-reply@us.greenhouse-mail.io", "Nordlys Capital", True),  # plateforme : toujours
        ("jobs-noreply@linkedin.com", "Benjamin, your application was sent to Fjell", True),
        ("careers@nordlys.com", "Thank you for your application", True),
        ("careers@nordlys.com", "Votre candidature au poste de stagiaire", True),
        ("talent@nordlys.com", "Invitation: technical interview", True),
        ("news@nordlys.com", "Our quarterly letter", False),  # objet sans candidature
        ("jobalerts-noreply@linkedin.com", "30 new jobs for you", False),  # alerte LinkedIn
        ("ami@gmail.com", "Your application", False),  # service grand public
        ("", "Your application", False),
    ],
)
def test_seul_un_message_qui_peut_parler_d_une_candidature_part_au_modele(
    sender, subject, expected
):
    assert found.candidate(msg(sender=sender, subject=subject)) is expected


# ---------------------------------------------------------------------------------------------
# L'employeur et l'intitulé : mot pour mot, sinon jetés
# ---------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Nordlys Capital", "Nordlys Capital"),
        ("Nordlys Capital Recruiting", "Nordlys Capital"),  # nom affiché : le suffixe part
        ("the Nordlys Capital team", None),  # pas écrit tel quel : jeté, pas rafistolé
        ("  Nordlys Capital. ", "Nordlys Capital"),
        ("Fjell Partners", None),  # pas écrit dans le message
        ("Greenhouse", None),  # la plateforme qui envoie, jamais l'employeur
        ("Recruiting", None),
        (None, None),
        (42, None),
    ],
)
def test_l_employeur_est_cite_mot_pour_mot_et_jamais_la_plateforme(raw, expected):
    assert found.employer_of(raw, msg(), 6000) == expected


def test_un_relais_n_est_jamais_l_employeur():
    linkedin = msg(
        text="Your application was sent to Fjell Partners. Software Engineer Intern · Oslo",
        subject="Benjamin, your application was sent to Fjell Partners",
        sender="jobs-noreply@linkedin.com",
        display="LinkedIn",
    )
    assert found.employer_of("LinkedIn", linkedin, 6000) is None
    assert found.employer_of("Fjell Partners", linkedin, 6000) == "Fjell Partners"


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Quant Research Intern (Summer 2027)", "Quant Research Intern (Summer 2027)"),
        ("Quant Research Intern", "Quant Research Intern"),
        ("Software Engineer Intern", None),  # pas écrit
        ("Nordlys Capital", None),  # l'employeur n'est pas un intitulé
        ("", None),
    ],
)
def test_l_intitule_est_cite_mot_pour_mot(raw, expected):
    assert found.title_of(raw, msg(), "Nordlys Capital", 6000) == expected


# ---------------------------------------------------------------------------------------------
# La preuve de l'employeur, l'offre prouvée
# ---------------------------------------------------------------------------------------------

OFFERS = [
    {"id": "o-site", "title": "Quant Research Intern", "url": "https://careers.nordlys.com/jobs/7"},
    {"id": "o-gh", "title": "Trader Intern", "url": "https://boards.greenhouse.io/nordlys/jobs/9"},
]


@pytest.mark.parametrize(
    ("sender", "offers", "expected"),
    [
        ("no-reply@us.greenhouse-mail.io", [], "platform"),
        ("no-reply@hackerrank.com", [], "platform"),
        ("jobs-noreply@linkedin.com", [], "platform"),  # relais connu
        ("careers@nordlys.com", OFFERS, "domain"),  # domaine d'une annonce de l'employeur
        ("careers@nordlys.com", [], None),  # domaine inconnu : rien ne le prouve
        ("careers@nordlys.careers", OFFERS, None),  # domaine qui reprend le nom : rien
        ("invite@calendly.com", OFFERS, None),  # un agenda, n'importe qui s'en sert
        ("ami@gmail.com", OFFERS, None),
    ],
)
def test_l_employeur_est_prouve_par_une_plateforme_ou_le_domaine_d_une_annonce(
    sender, offers, expected
):
    assert proof.found_proof(found.proof_kind(msg(sender=sender), offers)) == expected


def test_l_offre_n_est_prise_que_si_l_annonce_est_prouvee_et_unique():
    linked = [{**OFFERS[0], "by_link": True}, OFFERS[1]]
    assert found.offer_of("Quant Research Intern", linked) == "o-site"
    # Sans intitulé cité, un lien ne suffit pas (pied « autres offres chez X ») : aucune offre.
    assert found.offer_of(None, linked) is None
    # Le lien d'un autre poste ne désigne pas la candidature ; un mot seul ne suffit pas.
    assert found.offer_of("Data Engineer", linked) is None
    assert found.offer_of("Intern", linked) is None
    # Deux annonces liées : aucune.
    assert found.offer_of("Quant Research Intern", [{**o, "by_link": True} for o in OFFERS]) is None
    # Sans lien : employeur + intitulé exacts, une seule offre.
    assert found.offer_of("Trader Intern", OFFERS) == "o-gh"
    assert found.offer_of("Trader Intern (Summer 2027)", OFFERS) is None
    twins = [*OFFERS, {"id": "o-2", "title": "Trader Intern", "url": None}]
    assert found.offer_of("Trader Intern", twins) is None
    assert found.offer_of(None, OFFERS) is None


# ---------------------------------------------------------------------------------------------
# La lecture : le modèle recopie, le code vérifie
# ---------------------------------------------------------------------------------------------


class FakeModel(llm.LLMClient):
    def __init__(self, answer: dict):
        super().__init__(model="claude-haiku-5-5")
        self.answer = answer
        self.seen: list[tuple[str, str]] = []
        self.schemas: list[dict | None] = []

    def _call(self, system, user, max_out, schema):
        self.seen.append((system, user))
        self.schemas.append(schema)
        return Completion(text=json.dumps(self.answer), input_tokens=900, output_tokens=90)


def answer(**over) -> dict:
    return {
        "reading": "ack",
        "quote": "We have received your application and our team will review it.",
        "employer": "Nordlys Capital",
        "title": "Quant Research Intern (Summer 2027)",
        "when": None,
        "deadline": None,
        "duration": None,
        "link": None,
        **over,
    }


def test_un_accuse_prouve_est_trouve_et_sur():
    model = FakeModel(answer())
    hit = read.find(model, msg())
    assert hit is not None
    assert (hit.company, hit.title) == ("Nordlys Capital", "Quant Research Intern (Summer 2027)")
    assert hit.reading.sure and hit.reading.step == "sent"
    system, user = model.seen[0]
    assert "NON FIABLE" in system and "jamais la plateforme" in system
    assert "Candidature chez" not in user  # Kairo ne sait pas encore laquelle
    assert set(model.schemas[0]["required"]) >= {"employer", "title"}


def test_un_e_mail_sans_candidature_ou_sans_employeur_ecrit_n_a_pas_d_employeur():
    other = read.find(FakeModel(answer(reading="other", quote=None)), msg())
    assert (other.reading.reading, other.company, other.title) == ("other", None, None)
    assert read.find(FakeModel(answer(employer="Fjell Partners")), msg()).company is None
    assert read.find(FakeModel(answer(employer=None)), msg()).company is None


def test_un_intitule_absent_laisse_la_candidature_sans_titre():
    hit = read.find(FakeModel(answer(title="Head of Research")), msg())
    assert hit is not None and hit.title is None


def test_une_citation_inventee_n_est_jamais_sure():
    hit = read.find(FakeModel(answer(quote="We are pleased to confirm your application.")), msg())
    assert hit is not None
    assert hit.reading.quote is None and not hit.reading.sure and hit.reading.why == "reading"


def test_un_expediteur_non_authentifie_n_est_jamais_sur():
    hit = read.find(FakeModel(answer()), msg(authenticated=None))
    assert hit is not None and not hit.reading.sure and hit.reading.why == "sender"


def test_l_accuse_d_un_relais_se_lit_comme_un_accuse():
    linkedin = msg(
        text="Your application was sent to Fjell Partners.\nSoftware Engineer Intern · Oslo",
        subject="Benjamin, your application was sent to Fjell Partners",
        sender="jobs-noreply@linkedin.com",
        display="LinkedIn",
    )
    hit = read.find(
        FakeModel(
            answer(
                quote="Your application was sent to Fjell Partners.",
                employer="Fjell Partners",
                title="Software Engineer Intern",
            )
        ),
        linkedin,
    )
    assert hit is not None and hit.reading.sure


def test_ce_qui_part_en_base_ne_porte_jamais_le_corps():
    m = msg()
    hit = read.find(FakeModel(answer()), m)
    assert hit is not None
    sent = found_payload(m, hit, offer="o-site", proof="platform")
    assert sent["found_company"] == "Nordlys Capital"
    assert sent["found_offer"] == "o-site" and sent["found_proof"] == "platform"
    assert "application_id" not in sent and "candidates" not in sent
    flat = json.dumps(sent)
    assert "Powered by Greenhouse" not in flat and "Hi Benjamin" not in flat
    assert "no-reply@" not in flat  # le domaine, jamais l'adresse


@pytest.mark.parametrize(
    ("cited", "card", "same"),
    [
        ("Software Engineer Intern", "Software Engineer Intern, London (2027)", True),
        ("Quant Research Intern (Summer 2027)", "Quant Research Intern", True),
        ("Stagiaire Data (H/F)", "Stagiaire Data", True),
        ("Quant Trader Intern", "Software Engineer Intern", False),
        ("Intern", "Software Engineer Intern", False),  # un mot seul ne dit pas le poste
        ("", "Software Engineer Intern", False),
    ],
)
def test_le_poste_cite_est_il_celui_de_la_carte(cited, card, same):
    assert found.same_post(cited, card) is same
