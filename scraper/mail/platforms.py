"""Qui écrit au nom d'un employeur, et qui n'est jamais un recruteur.

Une plateforme de recrutement envoie au nom de l'employeur (candidature, test, rendez-vous) :
son domaine seul ne dit pas de quelle entreprise il s'agit, le nom doit être écrit dans le
message. Les listes sont fermées et relues à la main ; une plateforme absente n'est pas lue
(le message n'est pas un message de recruteur pour Kairo) — à ajouter ici, avec un test.
"""

from __future__ import annotations

# Domaines enregistrables (le dernier niveau compté avec le suffixe public, voir `registrable`).
APPLICANT_TRACKING = {
    "greenhouse.io", "greenhouse-mail.io", "lever.co", "ashbyhq.com", "myworkday.com",
    "workday.com", "myworkdayjobs.com", "smartrecruiters.com", "smartrecruitersmail.com",
    "icims.com", "taleo.net", "successfactors.com", "successfactors.eu", "jobvite.com",
    "teamtailor.com", "teamtailor-mail.com", "workable.com", "workablemail.com", "recruitee.com",
    "personio.de", "personio.com", "bamboohr.com", "breezy.hr", "jazzhr.com", "applytojob.com",
    "avature.net", "eightfold.ai", "phenompeople.com", "talentsoft.com", "cornerstoneondemand.com",
    "oraclecloud.com", "gem.com", "beamery.com", "paradox.ai", "welcomekit.co", "flatchr.io",
    "join.com", "pinpointhq.com", "rippling.com", "comeet.co", "dover.com",
    # Vus au registre le 28/10 (pages carrière de Morgan Stanley et Framatome) : Oleeo, Talentsoft.
    "tal.net", "talent-soft.com",
}  # fmt: skip

# Plateformes de test en ligne et d'entretien vidéo : le nom affiché sert aussi à l'échéance.
TEST_PLATFORMS = {
    "hackerrank.com": "HackerRank", "hackerrankforwork.com": "HackerRank",
    "codesignal.com": "CodeSignal", "codility.com": "Codility", "hirevue.com": "HireVue",
    "testgorilla.com": "TestGorilla", "coderbyte.com": "Coderbyte", "karat.com": "Karat",
    "mettl.com": "Mercer Mettl", "shl.com": "SHL", "pymetrics.ai": "pymetrics",
    "pymetrics.com": "pymetrics", "harver.com": "Harver", "criteriacorp.com": "Criteria",
    "arcticshores.com": "Arctic Shores", "sovaassessment.com": "Sova",
    "cappfinity.com": "Cappfinity",
    "modernhire.com": "Modern Hire", "sparkhire.com": "Spark Hire", "hireflix.com": "Hireflix",
    "qualified.io": "Qualified", "codingame.com": "CodinGame", "tests4geeks.com": "Tests4Geeks",
    "imocha.io": "iMocha", "devskiller.com": "DevSkiller", "glider.ai": "Glider",
    # Évaluations de marchés pour les fonds (vu le 13/10 : un test envoyé pour Millennium).
    "amplifyme.com": "AmplifyME",
}  # fmt: skip

SCHEDULING = {"calendly.com", "goodtime.io", "cronofy.com", "doodle.com", "zoom.us"}

# Des plateformes d'ATS hébergées sous le domaine d'un fournisseur qui écrit AUSSI pour lui-même :
# reconnues par leur sous-domaine, jamais par le domaine enregistrable (`oracle.com` reste celui
# d'Oracle employeur). Oracle HCM (Recruiting Cloud) écrit pour JPMorgan, Goldman… de
# `eino.fa.sender@workflow.mail.<centre>.cloud.oracle.com`, au nom affiché de l'employeur
# (décision de Ben du 04/11/2026 : une plateforme d'ATS comme Workday ou Greenhouse).
HOSTED_ATS = {"cloud.oracle.com": "Oracle HCM"}

# Hôtes de recrutement dédiés sous un domaine par ailleurs partagé. L'hôte exact est relu à la
# main ; son parent ne devient jamais une plateforme (Amazon marketplace, Facebook grand public).
EXACT_ATS = {
    "recruiting.facebook.com": "Meta Recruiting",
    "jobalerts.thalesgroup.com": "Thales Recruiting",
}

# LinkedIn relaie la décision d'un employeur pour une candidature « simplifiée » ; ses autres
# envois (alertes, suggestions, messages) ne sont pas d'un recruteur.
RELAYS = {"linkedin.com": {"jobs-noreply"}}

# Jamais un domaine d'employeur, même si l'annonce y est hébergée.
NOT_EMPLOYER = {
    "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.fr", "live.com",
    "yahoo.com", "yahoo.fr", "icloud.com", "me.com", "proton.me", "protonmail.com", "gmx.com",
    "gmx.fr", "orange.fr", "free.fr", "laposte.net", "wanadoo.fr", "linkedin.com", "indeed.com",
    "glassdoor.com", "welcometothejungle.com", "jobteaser.com", "efinancialcareers.com",
    "otta.com", "wellfound.com", "handshake.com", "joinhandshake.com", "google.com",
    "epfl.ch", "kairocareer.app",
}  # fmt: skip

# Des services qui envoient, de LEUR domaine, un texte écrit par n'importe lequel de leurs
# utilisateurs : invitation d'agenda ou de réunion, formulaire, notification de dépôt de code ou
# de document partagé, message d'un vendeur. Un tel e-mail peut dire « nous ne donnerons pas
# suite » sans venir de l'employeur : son domaine ne prouve jamais rien (`mail/proof.py`), même
# quand c'est celui de l'employeur (Microsoft, GitHub, Amazon). Il peut se rattacher (nom écrit) ;
# l'effet attend alors la personne. Liste fermée, relue à la main (28/10/2026).
SHARED_SENDERS = {
    "microsoft.com", "office.com", "office365.com", "sharepoint.com", "github.com",
    "gitlab.com", "atlassian.net", "atlassian.com", "slack.com", "notion.so", "dropbox.com",
    "docusign.net", "docusign.com", "figma.com", "canva.com", "discord.com", "facebook.com",
    "facebookmail.com", "eventbrite.com", "typeform.com",
    # Revue de sécurité du 28/10 : invitations iCloud (email.apple.com), demandes d'argent avec un
    # mot, factures avec un mémo du marchand, boutiques, partages avec un message.
    "apple.com", "paypal.com", "stripe.com", "shopify.com", "adobe.com",
    # Messagerie acheteur-vendeur des boutiques Amazon (marketplace.amazon.*) ; ses e-mails de
    # recrutement viennent d'amazon.jobs.
    "amazon.com", "amazon.fr", "amazon.de", "amazon.co.uk", "amazon.it", "amazon.es",
    "amazon.ca", "amazon.nl", "amazon.se", "amazon.pl", "amazon.com.au", "amazon.co.jp",
    "amazon.in",
}  # fmt: skip

# Les plateformes d'offres d'emploi : jamais l'employeur d'une candidature trouvée (176).
JOB_BOARDS = {
    "linkedin", "indeed", "glassdoor", "welcometothejungle", "jobteaser", "efinancialcareers",
    "otta", "wellfound", "handshake", "joinhandshake", "jobup", "monster", "stepstone",
}  # fmt: skip

# Suffixes publics à deux niveaux les plus courants (gresearch.co.uk → gresearch).
_TWO_LEVEL = {
    "co.uk", "ac.uk", "org.uk", "com.au", "co.jp", "co.in", "com.br", "co.kr", "com.sg", "com.hk",
    "co.nz", "com.cn", "co.za", "com.mx", "co.il",
}  # fmt: skip


def registrable(host: str) -> str:
    """Le domaine enregistrable d'un hôte : careers.janestreet.com → janestreet.com."""
    labels = [p for p in (host or "").strip().strip(".").lower().split(".") if p]
    if len(labels) < 2:
        return ".".join(labels)
    keep = 3 if ".".join(labels[-2:]) in _TWO_LEVEL and len(labels) >= 3 else 2
    return ".".join(labels[-keep:])


def label(host: str) -> str:
    """Le nom propre d'un domaine : janestreet.com → janestreet ; gresearch.co.uk → gresearch."""
    return registrable(host).split(".", 1)[0]


def hosted_ats(host: str) -> str | None:
    """Le suffixe d'une plateforme d'ATS hébergée (`HOSTED_ATS`) dont `host` est un sous-domaine
    (workflow.mail.us2.cloud.oracle.com → cloud.oracle.com) ; None sinon."""
    h = (host or "").strip().strip(".").lower()
    return next((s for s in HOSTED_ATS if h.endswith("." + s)), None)


def is_platform(host: str) -> bool:
    reg = registrable(host)
    return (
        host.lower().strip(".") in EXACT_ATS
        or reg in APPLICANT_TRACKING
        or reg in TEST_PLATFORMS
        or reg in SCHEDULING
        or hosted_ats(host) is not None
    )


def is_recruiting(host: str) -> bool:
    """Une plateforme de recrutement ou de test : elle écrit au nom de l'employeur (pas un
    outil d'agenda, que n'importe qui utilise)."""
    reg = registrable(host)
    return (
        host.lower().strip(".") in EXACT_ATS
        or reg in APPLICANT_TRACKING
        or reg in TEST_PLATFORMS
        or hosted_ats(host) is not None
    )


def relays_for(host: str, local: str) -> bool:
    """Un relais qui écrit pour l'employeur (LinkedIn, « jobs-noreply » seulement)."""
    return local in RELAYS.get(registrable(host), set())


def test_platform_of(url: str) -> str | None:
    """Le nom de la plateforme de test d'un lien (https://app.codesignal.com/… → CodeSignal)."""
    from urllib.parse import urlsplit

    try:
        host = urlsplit(url).hostname or ""
    except ValueError:
        return None
    return TEST_PLATFORMS.get(registrable(host))
