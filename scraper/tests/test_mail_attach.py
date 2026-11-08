"""Rattacher un e-mail de recruteur à UNE candidature du compte — sans jamais deviner.

Un e-mail vient soit d'un domaine de l'employeur, soit d'une plateforme de recrutement qui écrit
en son nom (Greenhouse, HackerRank…) : alors le nom de l'entreprise, ou un alias que la personne
a déclaré dans son Réseau, doit être ÉCRIT dans l'e-mail. Tout le reste (webmail, newsletters,
alertes d'emploi) n'est pas un e-mail de recruteur : il n'est ni gardé ni lu par le modèle.
Plusieurs candidatures possibles : la personne choisit (rattachement ambigu).

Revue de sécurité du 20/10 : un domaine qui reprend seulement le nom (`janestreet.careers`,
enregistrable par n'importe qui) dit de quelle candidature il s'agit sans PROUVER l'employeur.
Prouvé (`trusted`, `mail/proof.py`, élargi le 28/10 — les refus de pinterest.com restaient
« domaine inconnu ») : une plateforme, le domaine de l'annonce, un domaine que la personne a déjà
appliqué pour cette entreprise, un domaine officiel du dépôt, ou un domaine dont le libellé EST
le nom de l'entreprise, sur une extension historique (`.com`, codes pays).
"""

from __future__ import annotations

from datetime import UTC, datetime

from mail import proof, redecide
from mail.attach import Candidate, attach
from mail.message import Message

AT = datetime(2026, 10, 20, 9, 30, tzinfo=UTC)


def msg(sender: str, subject: str = "", text: str = "", name: str = "") -> Message:
    return Message(
        channel="gmail",
        message_id="<x@mail>",
        received_at=AT,
        sender=sender,
        display_name=name,
        subject=subject,
        text=text,
        links=(),
        authenticated=True,
    )


def cand(
    app: str,
    company: str,
    title: str = "Software Engineer Intern",
    url: str | None = None,
    keys: tuple[str, ...] | None = None,
    domains: tuple[str, ...] = (),
) -> Candidate:
    from mail.text import key_of

    return Candidate(
        application_id=app,
        status="applied",
        company=company,
        title=title,
        url=url,
        keys=keys or (key_of(company),),
        domains=domains,
    )


JANE = cand("a-jane", "Jane Street")
OPTIVER = cand("a-optiver", "Optiver")


def test_le_domaine_qui_porte_le_nom_rattache_et_prouve_sauf_sur_une_extension_vitrine():
    for sender, trusted in (
        ("recruiting@janestreet.com", True),
        ("no-reply@mail.janestreet.com", True),
        ("recruiting@janestreet.careers", False),
        ("recruiting@janestreet.jobs", False),
        ("recruiting@janestreet.ch", False),
    ):
        got = attach(msg(sender, "Your application"), [JANE, OPTIVER])
        assert (got.application_id, got.candidates, got.company) == (
            "a-jane",
            ("a-jane",),
            "Jane Street",
        )
        assert (got.trusted, got.proof) == (trusted, "name" if trusted else None), sender


def test_un_domaine_connu_de_la_personne_est_prouve_lui_seul():
    known = cand("a-jane", "Jane Street", domains=("janestreet.com",))
    got = attach(msg("recruiting@janestreet.com", "Your application"), [known])
    assert (got.application_id, got.trusted) == ("a-jane", True)
    assert attach(msg("no-reply@careers.janestreet.com", "Update"), [known]).trusted is True
    assert attach(msg("recruiting@janestreet.careers", "Update"), [known]).trusted is False


def test_le_domaine_de_l_annonce_est_prouve():
    ts = cand("a-ts", "Two Sigma", url="https://careers.twosigma.com/careers/JobDetail/1")
    got = attach(msg("noreply@twosigma.com", "Application"), [ts])
    assert (got.application_id, got.trusted) == ("a-ts", True)
    assert got.proof == "posting"
    # Un autre domaine qui reprend le nom, sur un code pays : rattaché, pas prouvé (n'importe
    # qui enregistre un `.co.uk` ; un domaine vérifié passe par `mail_domains`).
    gr = cand("a-gr", "G-Research", url="https://www.gresearch.com/join-us/123")
    got = attach(msg("recruitment@gresearch.co.uk", "Next steps"), [gr])
    assert (got.application_id, got.trusted, got.proof) == ("a-gr", False, None)
    # Une annonce hébergée par une plateforme ne donne pas de domaine d'employeur.
    pin = cand("a-pin", "Pinterest", url="https://boards.greenhouse.io/pinterest/jobs/1")
    assert attach(msg("someone@greenhouse.io", "Hello"), [pin]) is None


def test_une_plateforme_rattache_par_le_nom_ecrit_dans_l_e_mail():
    got = attach(
        msg("no-reply@us.greenhouse-mail.io", "Thank you for applying to Optiver"), [JANE, OPTIVER]
    )
    assert (got.application_id, got.trusted) == ("a-optiver", True)
    got = attach(
        msg(
            "notifications@hackerrank.com",
            "Coding challenge",
            "Jane Street has invited you to take a test.",
        ),
        [JANE, OPTIVER],
    )
    assert (got.application_id, got.trusted) == ("a-jane", True)


def test_les_hotes_recrutement_dedies_sont_prouves_sans_ouvrir_leur_parent():
    meta = cand("a-meta", "Meta")
    got = attach(msg("jobs@recruiting.facebook.com", "Meta application update"), [meta])
    assert (got.application_id, got.trusted, got.proof) == ("a-meta", True, "platform")
    assert attach(msg("someone@facebook.com", "Meta application update"), [meta]) is None


def test_une_plateforme_sans_nom_d_entreprise_n_est_rattachee_a_rien():
    assert attach(msg("no-reply@greenhouse.io", "Thank you for applying"), [JANE, OPTIVER]) is None


def test_ni_webmail_ni_newsletter_ni_alerte_d_emploi():
    assert attach(msg("someone@gmail.com", "Jane Street referral"), [JANE]) is None
    assert attach(msg("news@efinancialcareers.com", "Jane Street is hiring"), [JANE]) is None
    assert attach(msg("jobalerts-noreply@linkedin.com", "Jane Street: new jobs"), [JANE]) is None


def test_linkedin_relaie_la_decision_de_l_employeur():
    got = attach(
        msg(
            "jobs-noreply@linkedin.com",
            "Your application to Software Engineer Intern at Jane Street",
        ),
        [JANE],
    )
    assert (got.application_id, got.trusted) == ("a-jane", True)


def test_le_nom_se_lit_en_mots_entiers():
    meta = cand("a-meta", "Meta")
    assert attach(msg("no-reply@greenhouse.io", "Metadata team update"), [meta]) is None
    got = attach(msg("no-reply@greenhouse.io", "Your Meta application"), [meta])
    assert got.application_id == "a-meta"


def test_un_alias_declare_dans_le_reseau():
    qrt = cand("a-qrt", "QRT", keys=("qrt", "qube research technologies"))
    got = attach(msg("no-reply@ashbyhq.com", "Qube Research & Technologies — next steps"), [qrt])
    assert got.application_id == "a-qrt"
    assert attach(msg("talent@qube-rt.com", "Next steps"), [qrt]) is None


def test_un_alias_qui_reprend_le_domaine_le_rattache_et_le_prouve():
    """docs/MAILSYNC.md § 6 : « QRT » écrit de qube-rt.com ; l'alias « Qube RT » du Réseau suffit
    — un alias explicite de la personne, mots collés (28/10)."""
    qrt = cand("a-qrt", "QRT", keys=("qrt", "qube rt", "qube research technologies"))
    got = attach(msg("talent@qube-rt.com", "Next steps"), [qrt])
    assert (got.application_id, got.trusted, got.proof) == ("a-qrt", True, "name")
    # Sans l'alias : le domaine ne reprend pas « qrt », rien ne se rattache.
    assert attach(msg("talent@qube-rt.com", "Next steps"), [cand("a-qrt", "QRT")]) is None


def test_deux_candidatures_chez_le_meme_employeur_l_intitule_departage():
    swe = cand("a-swe", "Jane Street", "Software Engineer Intern")
    trader = cand("a-trader", "Jane Street", "Quantitative Trader Intern")
    got = attach(
        msg("recruiting@janestreet.com", "Quantitative Trader Intern — update"), [swe, trader]
    )
    assert (got.application_id, got.candidates) == ("a-trader", ("a-trader",))


def test_deux_candidatures_sans_intitule_c_est_ambigu():
    swe = cand("a-swe", "Jane Street", "Software Engineer Intern")
    trader = cand("a-trader", "Jane Street", "Quantitative Trader Intern")
    got = attach(msg("recruiting@janestreet.com", "Your application"), [swe, trader])
    assert got.application_id is None
    assert set(got.candidates) == {"a-swe", "a-trader"}


def test_l_identifiant_d_annonce_cite_prime_sur_un_titre_semblable():
    berlin = cand("a-berlin", "Amazon", "System Engineer Intern", "https://amazon.jobs/en/jobs/10571716/x")
    dublin = cand("a-dublin", "Amazon", "System Engineer Intern", "https://amazon.jobs/en/jobs/99999999/y")
    got = attach(
        msg(
            "jobs@greenhouse-mail.io",
            "Application update",
            "System Engineer Intern (ID: 10571716)",
            "Amazon Jobs",
        ),
        [dublin, berlin],
    )
    assert (got.application_id, got.candidates) == ("a-berlin", ("a-berlin",))


def test_le_titre_cite_departage_sans_inventer_un_autre_poste():
    ads = cand("a-ads", "Mirakl", "Software Engineer Intern - Ads")
    ai = cand("a-ai", "Mirakl", "AI Research Intern")
    got = attach(msg("jobs@mirakl.com", "Update", "Software Engineer Intern - Ads"), [ai, ads])
    assert (got.application_id, got.candidates) == ("a-ads", ("a-ads",))


def test_le_domaine_d_une_entreprise_au_nom_plus_long():
    """« Citadel Securities » écrit de citadel.com : le domaine reprend le début du nom, donc il
    faut aussi le nom dans l'e-mail pour que le rattachement soit sûr."""
    citadel = cand("a-cit", "Citadel Securities")
    got = attach(msg("campus@citadel.com", "Citadel Securities — Online Assessment"), [citadel])
    assert (got.application_id, got.trusted) == ("a-cit", False)
    got = attach(msg("campus@citadel.com", "Online Assessment"), [citadel])
    assert (got.application_id, got.candidates) == (None, ("a-cit",))


# Une demande à un labo (migration 211) ne se rattache que par l'adresse EXACTE que la personne a
# saisie : jamais par le domaine ni le nom de l'université (tout son courrier universitaire).
LAB = Candidate(
    application_id="a-lab",
    status="applied",
    company="MIT",
    title="Stage de recherche — CSAIL",
    url=None,
    keys=(),
    senders=("ada@csail.mit.edu",),
)


def test_une_demande_a_un_labo_ne_se_rattache_que_par_l_adresse_saisie():
    reply = attach(msg("Ada@csail.mit.edu", "Re: Stage de recherche", name="Ada Lovelace"), [LAB])
    assert reply is not None and reply.application_id == "a-lab" and reply.trusted
    for other in ("registrar@mit.edu", "news@csail.mit.edu", "noreply@mit.edu"):
        assert attach(msg(other, "MIT news", "MIT"), [LAB]) is None, other


def test_la_reponse_d_un_labo_porte_une_preuve_que_la_base_admet():
    # La 196 n'admet que les preuves de `proof.KINDS` (`mail_message.sender_proof`) : l'adresse
    # saisie par la personne est `known`, comme un domaine qu'elle a appliqué elle-même.
    reply = attach(msg("ada@csail.mit.edu", "Re: Stage de recherche"), [LAB])
    assert reply is not None and reply.proof == "known" and reply.proof in proof.KINDS


def test_le_rejeu_ne_prouve_jamais_un_labo_par_son_seul_domaine():
    # Le rejeu (196) ne connaît que le domaine de l'expéditeur : sans l'adresse entière, un
    # message en attente d'une demande à un labo reste en attente.
    row = {
        "id": "m-1",
        "why": "domain",
        "reading": "rejection",
        "quote": "Unfortunately we cannot offer you a position",
        "sender_domain": "csail.mit.edu",
        "application_id": "a-lab",
    }
    assert redecide.verdict(row, [LAB], lambda _company: []) is None


MSRP = Candidate(
    application_id="a-msrp",
    status="applied",
    company="MIT",
    title="MIT Summer Research Program",
    url="https://oge.mit.edu/msrp",
    keys=("mit",),
)


def test_l_adresse_saisie_designe_la_demande_et_elle_seule():
    # Une carte de l'établissement dont l'annonce est sur le même domaine (mit.edu) ne partage
    # jamais la réponse du labo : l'adresse exacte désigne la demande, comme un intitulé cité.
    reply = attach(msg("ada@csail.mit.edu", "Re: your email"), [MSRP, LAB])
    assert reply is not None
    assert (reply.application_id, reply.candidates, reply.titled) == ("a-lab", ("a-lab",), True)
    # Un autre expéditeur de mit.edu reste à la carte de l'établissement, jamais à la demande.
    other = attach(msg("admissions@mit.edu", "MIT Summer Research Program"), [MSRP, LAB])
    assert other is not None and "a-lab" not in other.candidates
