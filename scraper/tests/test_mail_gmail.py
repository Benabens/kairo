"""La boîte Gmail du propriétaire, en lecture seule, depuis son Mac (docs/adr/0001).

Aucun test ne touche le réseau : les réponses de Google sont simulées (httpx.MockTransport) sur
la forme documentée de l'API Gmail (users.messages.get, format=full). Noms et adresses fictifs.
"""

from __future__ import annotations

import base64
import json
import os
import stat
from datetime import UTC, datetime
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from mail import gmail
from mail.attach import Candidate


def b64(text: str) -> str:
    return base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")


def api_message(
    *,
    sender: str = "Jane Street Recruiting <recruiting@janestreet.com>",
    subject: str = "Your application",
    plain: str | None = "Hello,\nWe have decided not to move forward.",
    html: str | None = None,
    auth: str | None = None,
    internal_ms: int = 1_792_483_200_000,
    message_id: str = "<CAF123@mail.janestreet.com>",
) -> dict:
    headers = [
        {"name": "From", "value": sender},
        {"name": "Subject", "value": subject},
        {"name": "Message-ID", "value": message_id},
        {"name": "To", "value": "candidate@example.org"},
    ]
    if auth is not None:
        headers.insert(0, {"name": "Authentication-Results", "value": auth})
    parts = []
    if plain is not None:
        parts.append({"mimeType": "text/plain", "body": {"data": b64(plain)}})
    if html is not None:
        parts.append({"mimeType": "text/html", "body": {"data": b64(html)}})
    return {
        "id": "18c0ffee",
        "threadId": "18c0ffee",
        "internalDate": str(internal_ms),
        "payload": {"mimeType": "multipart/alternative", "headers": headers, "parts": parts},
    }


GOOGLE_PASS = (
    "mx.google.com; dkim=pass header.i=@janestreet.com header.s=s1 header.b=abc; "
    "spf=pass (google.com: domain of bounce@janestreet.com designates 1.2.3.4) "
    "smtp.mailfrom=bounce@janestreet.com; dmarc=pass (p=REJECT sp=REJECT dis=NONE) "
    "header.from=janestreet.com"
)


def test_un_message_de_l_api_devient_un_message_a_lire():
    m = gmail.message_of(api_message(auth=GOOGLE_PASS))
    assert (m.channel, m.sender, m.display_name) == (
        "gmail",
        "recruiting@janestreet.com",
        "Jane Street Recruiting",
    )
    assert m.subject == "Your application"
    assert m.received_at == datetime.fromtimestamp(1_792_483_200, tz=UTC)
    assert "decided not to move forward" in m.text
    assert m.message_id == "<CAF123@mail.janestreet.com>"
    assert m.authenticated is True


@pytest.mark.parametrize(
    ("auth", "expected"),
    [
        (GOOGLE_PASS, True),
        (
            "mx.google.com; dkim=fail header.i=@janestreet.com; spf=softfail; "
            "dmarc=fail header.from=janestreet.com",
            False,
        ),
        # Un en-tête posé par un autre serveur que Google ne prouve rien.
        ("evil.example; dmarc=pass header.from=janestreet.com", None),
        # DMARC absent, DKIM aligné sur le domaine de l'adresse : prouvé.
        ("mx.google.com; dkim=pass header.i=@mail.janestreet.com; spf=neutral", True),
        # DKIM d'un autre domaine (relais) sans DMARC : pas prouvé.
        ("mx.google.com; dkim=pass header.i=@sendgrid.net; spf=pass", None),
        (None, None),
        # DMARC sans le domaine : pas une preuve.
        ("mx.google.com; dmarc=pass", None),
    ],
)
def test_l_authentification_se_lit_dans_l_en_tete_de_google(auth, expected):
    assert gmail.message_of(api_message(auth=auth)).authenticated is expected


def test_le_html_seul_et_ses_liens_https():
    html = (
        '<p>Please complete the <b>assessment</b>: <a href="https://www.hackerrank.com/t/1">start</a>'
        ' or <a href="http://insecure.example/x">this</a>.</p><style>.x{}</style>'
    )
    m = gmail.message_of(api_message(plain=None, html=html))
    assert "Please complete the assessment" in m.text
    assert m.links == ("https://www.hackerrank.com/t/1",)


def test_la_conversation_citee_n_est_pas_lue():
    plain = (
        "Thanks, see you Thursday.\n\nOn Mon, Oct 19, 2026 at 9:00 AM Someone <a@b.c> wrote:\n"
        "> older text"
    )
    m = gmail.message_of(api_message(plain=plain))
    assert "older text" not in m.text


def cand(company: str, url: str | None = None) -> Candidate:
    from mail.text import key_of

    return Candidate(
        application_id="x",
        status="applied",
        company=company,
        title="Intern",
        url=url,
        keys=(key_of(company),),
    )


def test_la_requete_ne_demande_que_les_recruteurs():
    since = datetime(2026, 10, 6, tzinfo=UTC)
    queries = gmail.queries(
        [cand("Jane Street"), cand("Two Sigma", "https://careers.twosigma.com/x"), cand("Optiver")],
        since,
    )
    joined = " ".join(queries)
    assert all(q.startswith(f"after:{int(since.timestamp())} ") for q in queries)
    assert all("-in:sent" in q and "-in:spam" in q for q in queries)
    for needed in (
        "greenhouse.io",
        "hackerrank.com",
        "janestreet",
        "twosigma.com",
        '"jane street"',
        "jobs-noreply@linkedin.com",
    ):
        assert needed in joined
    assert "from:linkedin.com" not in joined  # pas tout LinkedIn
    assert all(len(q) <= gmail.MAX_QUERY for q in queries)


def test_trouver_une_candidature_demande_aussi_les_objets_qui_en_parlent_dans_la_fenetre():
    since, until = datetime(2026, 7, 1, tzinfo=UTC), datetime(2026, 7, 8, tzinfo=UTC)
    plain = gmail.queries([], since, until)
    queries = gmail.queries([], since, until, found=True)
    assert len(queries) > len(plain)
    window = f"after:{int(since.timestamp())} before:{int(until.timestamp())} "
    assert all(q.startswith(window) for q in queries)
    extra = [q for q in queries if q not in plain]
    assert all("subject:application" in q or "subject:entretien" in q for q in extra[:1])
    # Promotions, réseaux sociaux et forums ne sont pas demandés pour ces objets-là.
    assert all("-category:promotions" in q and "-category:social" in q for q in extra)
    assert all(len(q) <= gmail.MAX_QUERY for q in queries)


def test_l_autorisation_ne_demande_que_la_lecture_avec_pkce():
    flow = gmail.AuthFlow(client_id="cid.apps.googleusercontent.com", client_secret="s", port=53111)
    url = urlsplit(flow.url())
    q = {k: v[0] for k, v in parse_qs(url.query).items()}
    assert url.netloc == "accounts.google.com"
    assert q["scope"] == "https://www.googleapis.com/auth/gmail.readonly"
    assert q["redirect_uri"] == "http://127.0.0.1:53111"
    assert q["code_challenge_method"] == "S256" and len(q["code_challenge"]) >= 43
    assert q["access_type"] == "offline" and q["state"] == flow.state
    with pytest.raises(gmail.AuthError, match="état"):
        flow.code_from({"state": ["autre"], "code": ["c"]})
    with pytest.raises(gmail.AuthError, match="refus"):
        flow.code_from({"state": [flow.state], "error": ["access_denied"]})
    assert flow.code_from({"state": [flow.state], "code": ["4/abc"]}) == "4/abc"


def test_le_jeton_est_garde_hors_du_depot_et_lisible_par_ben_seul(tmp_path):
    path = tmp_path / "kairo" / "gmail-token.json"
    gmail.save_token(
        path, {"refresh_token": "1//r", "scope": "https://www.googleapis.com/auth/gmail.readonly"}
    )
    assert stat.S_IMODE(os.stat(path).st_mode) == 0o600
    assert json.loads(path.read_text())["refresh_token"] == "1//r"
    repo = gmail.REPO_ROOT / "scraper" / "gmail-token.json"
    with pytest.raises(gmail.AuthError, match="dépôt"):
        gmail.save_token(repo, {"refresh_token": "x"})


def test_un_jeton_qui_donne_plus_que_la_lecture_est_refuse(tmp_path):
    with pytest.raises(gmail.AuthError, match="lecture seule"):
        gmail.check_scope("https://www.googleapis.com/auth/gmail.readonly https://mail.google.com/")
    gmail.check_scope("https://www.googleapis.com/auth/gmail.readonly")


def test_la_boite_se_lit_par_l_api_et_seulement_elle():
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.url.host == "oauth2.googleapis.com":
            return httpx.Response(200, json={"access_token": "ya29.t", "expires_in": 3599})
        if request.url.path.endswith("/messages"):
            return httpx.Response(200, json={"messages": [{"id": "m1"}, {"id": "m2"}]})
        return httpx.Response(200, json=api_message(message_id=f"<{request.url.path[-2:]}@x>"))

    box = gmail.Mailbox(
        token={"refresh_token": "1//r"},
        client={"client_id": "c", "client_secret": "s"},
        http=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    ids = box.list_ids("after:1 from:(greenhouse.io)")
    assert ids == ["m1", "m2"]
    got = box.get("m1")
    assert got.message_id == "<m1@x>"
    hosts = {r.url.host for r in seen}
    assert hosts == {"oauth2.googleapis.com", "gmail.googleapis.com"}
    assert all(r.method == "GET" for r in seen if r.url.host == "gmail.googleapis.com")
    assert seen[-1].url.params["format"] == "full"
    assert all(
        r.headers["authorization"] == "Bearer ya29.t"
        for r in seen
        if r.url.host == "gmail.googleapis.com"
    )


def test_un_jeton_expire_ou_revoque_le_dit_clairement():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            400,
            json={
                "error": "invalid_grant",
                "error_description": "Token has been expired or revoked.",
            },
        )

    box = gmail.Mailbox(
        token={"refresh_token": "1//r"},
        client={"client_id": "c", "client_secret": "s"},
        http=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    with pytest.raises(gmail.AuthError, match="mail_sync.py auth"):
        box.list_ids("after:1")


def test_un_en_tete_forge_sous_celui_de_google_ne_prouve_rien():
    """Revue de sécurité du 20/10 : Google pose SON en-tête en tête ; un second, écrit dans le
    message par l'expéditeur, ne compte pas, même s'il se dit de mx.google.com."""
    api = api_message(auth="mx.google.com; spf=neutral smtp.mailfrom=janestreet.com")
    api["payload"]["headers"].insert(
        1,
        {
            "name": "Authentication-Results",
            "value": "mx.google.com; dmarc=pass header.from=janestreet.com",
        },
    )
    assert gmail.message_of(api).authenticated is None


def test_une_demande_a_un_labo_ne_demande_que_l_adresse_saisie():
    lab = Candidate(
        application_id="lab",
        status="saved",
        company="ETH Zurich",
        title="Stage de recherche — labo",
        url=None,
        keys=(),
        senders=("ada@inf.ethz.ch",),
    )
    joined = " ".join(gmail.queries([lab], datetime(2026, 10, 6, tzinfo=UTC)))
    assert "from:ada@inf.ethz.ch" in joined
    assert (
        "from:ethz.ch" not in joined and "ethzurich" not in joined and '"eth zurich"' not in joined
    )
