"""Les e-mails que Kairo ne voyait pas, ou laissait « à vérifier » en silence (décisions de Ben du
04/11/2026, brief « mail-pending » ; docs/MAILSYNC.md § 1 ter).

- Oracle HCM (`*.cloud.oracle.com`) est une plateforme d'ATS : l'accusé de JPMorgan du 14/10
  était écarté sur ses en-têtes (domaine inconnu, objet « your job application » hors du tri).
- L'employeur se reconnaît par les alias EXPLICITES du catalogue des firmes (`top_firms.yaml`).
- Une candidature trouvée sans intitulé écrit prend celui du test ou l'objet (« à confirmer »).
- Le réessai reprend TOUS les e-mails en attente, pas seulement deux raisons.

Réponses enregistrées : `fixtures/mail/pending_0411.json` (en-têtes de la boîte du propriétaire,
anonymisés ; corps réécrits sans rien de personnel).
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

from mail import found, gmail, platforms, proof, redecide
from mail.message import Message

REC = json.loads((Path(__file__).parent / "fixtures/mail/pending_0411.json").read_text())


def head(h: dict, text: str = "") -> Message:
    return Message(
        channel="gmail",
        message_id=f"<{h['seen']}@{h['sender'].split('@')[1]}>",
        received_at=datetime.fromisoformat(h["seen"].replace("Z", "+00:00")),
        sender=h["sender"],
        display_name=h["display"],
        subject=h["subject"],
        text=text,
        links=(),
        authenticated=True,
    )


# ---------------------------------------------------------------------------------------------
# (a) Oracle HCM : une plateforme d'ATS, jamais oracle.com lui-même
# ---------------------------------------------------------------------------------------------


@pytest.mark.parametrize("h", REC["headers"], ids=lambda h: h["subject"][:40])
def test_le_tri_sur_les_en_tetes_garde_les_e_mails_d_oracle_hcm(h):
    assert found.candidate(head(h)) is h["kept"]


def test_oracle_hcm_est_une_plateforme_d_ats_mais_pas_oracle_com():
    assert platforms.is_recruiting("workflow.mail.us2.cloud.oracle.com")
    assert platforms.is_recruiting("workflow.mail.em2.cloud.oracle.com")
    assert proof.of("workflow.mail.us2.cloud.oracle.com") == "platform"
    # Oracle écrit aussi pour lui-même de oracle.com : jamais une plateforme, jamais une preuve.
    assert not platforms.is_platform("oracle.com")
    assert proof.of("oracle.com", names=("goldman sachs",)) is None
    # Une inclusion ne compte pas.
    assert not platforms.is_platform("cloud.oracle.com.evil.example")
    assert not platforms.is_platform("notcloud.oracle.com")


def test_la_requete_gmail_demande_les_e_mails_d_oracle_hcm():
    since = datetime(2026, 10, 14, tzinfo=UTC)
    assert any("from:cloud.oracle.com" in q for q in gmail.queries([], since, found=True))


def test_le_nom_affiche_rh_de_l_employeur_donne_l_employeur():
    """« JPMorgan Chase & Co. Human Resources » : la plateforme écrit pour l'employeur nommé."""
    h = REC["headers"][0]
    msg = head(h, REC["jpm_ack_text"])
    assert (
        found.employer_of("JPMorgan Chase & Co. Human Resources", msg, 6000)
        == "JPMorgan Chase & Co"
    )
    # Jamais la plateforme elle-même.
    assert found.employer_of("Oracle", msg, 6000) is None


# ---------------------------------------------------------------------------------------------
# Alias EXPLICITES du catalogue des firmes (top_firms.yaml) : le même employeur
# ---------------------------------------------------------------------------------------------


def card(company: str, title: str = "Software Engineer Intern", app: str = "a-1", status="applied"):
    from mail.attach import Candidate
    from mail.text import key_of

    keys = (key_of(company),)
    return Candidate(
        application_id=app,
        status=status,
        company=company,
        title=title,
        url=None,
        keys=keys,
        official=tuple(sorted(proof.index().official_of(keys))),
        names=tuple(sorted(proof.index().names_of(keys))),
    )


def test_le_nom_d_un_alias_du_catalogue_rattache_a_la_carte():
    from mail.attach import attach

    h = REC["headers"][0]
    msg = head(h, "Thank you for applying to J.P. Morgan.")
    hit = attach(
        msg, [card("JPMorganChase", "2027 Software Engineer Program - Summer Internship - Dublin")]
    )
    assert hit is not None and hit.application_id == "a-1"
    assert hit.trusted and hit.proof == "platform"


def test_un_alias_ne_prouve_jamais_un_domaine():
    """Les alias du catalogue disent le même employeur ; la règle `name` (libellé du domaine) ne
    lit que les noms des cartes et du Réseau — `hrt.com` ne prouve pas Hudson River Trading."""
    from mail.attach import attach

    hrt = card("Hudson River Trading")
    assert "hrt" in hrt.names
    msg = Message(
        "gmail",
        "<x@hrt>",
        datetime(2026, 10, 1, tzinfo=UTC),
        "jobs@hrt.com",
        "HRT",
        "Your application",
        "Hudson River Trading",
        (),
        True,
    )
    hit = attach(msg, [hrt])
    assert hit is None or not hit.trusted


@pytest.mark.parametrize(
    ("cited", "company"),
    [
        ("JPMorgan Chase & Co", "JPMorganChase"),
        ("IMC", "IMC Trading"),
        ("Millennium Management", "Millennium"),
    ],
)
def test_l_employeur_cite_retrouve_ses_cartes_sous_un_autre_nom_du_catalogue(cited, company):
    from mail.attach import related

    who = related([card(company)], cited)
    assert who.names, "la carte de l'employeur est retrouvée"
    assert set(found.firm_names(cited)) >= {found.firm_names(company)[0]}


def test_un_nom_hors_catalogue_n_a_pas_d_alias():
    from mail.attach import related

    assert related([card("Nordlys Capital")], "Nordlys").names == ()
    assert found.firm_names("Nordlys") == []


# ---------------------------------------------------------------------------------------------
# (c) Employeur prouvé, pas d'intitulé : celui du test, sinon l'objet (« à confirmer »)
# ---------------------------------------------------------------------------------------------


@pytest.mark.parametrize("case", REC["subject_titles"], ids=lambda c: c["subject"][:40])
def test_l_intitule_devine_est_celui_du_test_sinon_l_objet(case):
    platform = "HackerRank" if "HackerRank" in case["subject"] else None
    assert found.subject_title(case["subject"], case["company"], platform=platform) == case["title"]


def test_l_intitule_devine_est_toujours_ecrit_dans_le_message():
    from mail.text import contains_words, key_of

    for case in REC["subject_titles"]:
        title = found.subject_title(case["subject"], case["company"], platform="HackerRank")
        assert title and contains_words(key_of(case["subject"]), key_of(title))


def test_sans_objet_aucun_intitule_devine():
    assert found.subject_title("", "IMC") is None
    assert found.subject_title(None, "IMC") is None


# ---------------------------------------------------------------------------------------------
# Lectures relevées dans l'essai à blanc du 04/11 (citations retrouvées, anonymes)
# ---------------------------------------------------------------------------------------------


def test_l_accuse_d_oracle_hcm_est_une_lecture_sure():
    from mail import read

    assert read.supports("ack", REC["jpm_ack_answer"]["quote"])


def test_un_entretien_differe_a_rendre_est_un_test():
    from mail import read

    assert read.supports(
        "assessment", "This round is a voice-to-voice, take-home interview powered by Chakra."
    )


def test_un_e_mail_n_emporte_jamais_plus_de_dix_cartes_possibles():
    from mail.attach import Attachment
    from mail.read import Reading
    from mail.record import payload

    msg = head(REC["headers"][0])
    many = Attachment(None, tuple(f"a-{i}" for i in range(14)), "Pinterest")
    out = payload(msg, many, Reading("other", None, True, None, None))
    assert out["candidates"] == [f"a-{i}" for i in range(10)]


def test_le_rejeu_flow_traders_choisit_son_unique_carte_reperee():
    sample = next(row for row in json.loads(
        (Path(__file__).parent / "fixtures/mail/missed_applications_0611.json").read_text()
    ) if row["case"] == "flow_traders")
    candidate = card(sample["company"], sample["title"], status="saved")
    item = redecide.attempt(
        {"id": "00000000-0000-0000-0000-000000000001", "reading": sample["reading"],
         "quote": sample["quote"], "sender_domain": sample["sender_domain"],
         "subject": sample["subject"], "application_id": None,
         "candidates": [candidate.application_id], "found_company": None},
        [candidate], lambda _company, _names: [],
    )
    assert item["application_id"] == candidate.application_id
    assert (item["sure"], item["proof"], item["why"]) == (True, "official", None)
