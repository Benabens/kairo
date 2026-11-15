"""La boîte Gmail du propriétaire, en LECTURE SEULE, depuis son Mac (docs/adr/0001).

- Autorisation : client OAuth « application de bureau » d'un projet Google À PART (pas le client
  de connexion de Kairo), scope `gmail.readonly` et rien d'autre, PKCE, redirection sur
  127.0.0.1 (port choisi par le système). Le jeton de rafraîchissement est écrit dans un fichier
  local lisible par Ben seul (0600), JAMAIS dans le dépôt, jamais en base, jamais dans un journal.
- Lecture : l'API Gmail (`gmail.googleapis.com`), en GET seulement. La requête ne demande que
  les messages des plateformes de recrutement, des domaines des employeurs de ses candidatures,
  ceux dont l'objet nomme une de ses entreprises et — pour trouver les candidatures que Kairo
  ne connaît pas (176) — ceux dont l'objet parle d'une candidature ; le reste de la boîte n'est
  jamais lu.
- Authentification de l'expéditeur : l'en-tête `Authentication-Results` posé par Google
  (`mx.google.com`) seulement — DMARC, ou DKIM aligné sur le domaine de l'adresse.
- Débit (bug du 22/10, docs/MAIL-CONNECT.md § 8) : Google compte des UNITÉS par minute et
  par compte (6 000 depuis le 16/10/2026 ; `messages.list` 5, `messages.get` 20 en en-têtes, 60
  en entier). Chaque boîte dépense au plus `UNITS_PER_MINUTE` ; une réponse « débit dépassé »
  (429, ou 403 de raison `rateLimitExceeded` / `userRateLimitExceeded` / `quotaExceeded`) fait
  attendre puis reprendre, jamais « reconnecter ». Le message entier n'est demandé qu'après le
  tri sur ses en-têtes (`sync.read_all`).
"""

from __future__ import annotations

import base64
import hashlib
import http.server
import json
import os
import random
import re
import secrets
import threading
import time
import webbrowser
from collections import Counter
from datetime import UTC, datetime
from email.utils import parseaddr, parsedate_to_datetime
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

import httpx

from mail import platforms
from mail.attach import Candidate
from mail.message import Message
from mail.text import compact, links_of, plain_text, without_quoted

SCOPE = "https://www.googleapis.com/auth/gmail.readonly"
AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
API = "https://gmail.googleapis.com/gmail/v1/users/me"
REPO_ROOT = Path(__file__).resolve().parents[2]
CONFIG_DIR = Path(os.environ.get("KAIRO_GMAIL_DIR") or Path.home() / ".config" / "kairo")
CLIENT_FILE = CONFIG_DIR / "gmail-client.json"
TOKEN_FILE = CONFIG_DIR / "gmail-token.json"
# Gmail accepte de longues requêtes ; on les coupe pour rester loin de toute limite.
MAX_QUERY = 1500
TIMEOUT_S = 30.0

# Le coût de chaque appel, en unités de quota (https://developers.google.com/workspace/gmail/api/
# reference/quota, page du 16/10/2026) : la limite est de 6 000 unités par minute, par compte et
# par projet Google.
UNITS = {"list": 5, "metadata": 20, "full": 60}
# Ce qu'une boîte dépense au plus : 80 % de la limite, et pas plus de `BURST` d'un coup — sur
# n'importe quelle minute, BURST + UNITS_PER_MINUTE = 5 400 < 6 000.
UNITS_PER_MINUTE = 4800
BURST = 600
# Les en-têtes qui suffisent au tri (`attach.could_attach`, `found.candidate`) et à l'empreinte.
HEAD = ("From", "Subject", "Message-ID")
# « Débit dépassé » : on attend puis on reprend. Après RETRIES attentes (1, 2, 4… 64 s, environ
# deux minutes en tout), la passe s'arrête en le disant et reprend plus tard (`RateLimited`).
RATE_REASONS = {
    "rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded", "RATE_LIMIT_EXCEEDED",
}  # fmt: skip
RETRIES = 7
BACKOFF_MAX_S = 64.0
RETRY_AFTER_MAX_S = 120.0
# Une panne passagère de Google : même attente, puis l'erreur comme avant.
TRANSIENT = {500, 502, 503, 504}
RATE_LIMITED = "Gmail limite le débit de lecture : reprise à la prochaine passe"


class AuthError(RuntimeError):
    """L'autorisation manque, a expiré ou a été retirée : Ben doit la refaire (`auth`)."""


class RateLimited(RuntimeError):
    """Google refuse encore après toutes les attentes : la passe s'arrête là (ce qui est lu est
    gardé) et reprend plus tard. Jamais « reconnecter »."""

    def __init__(self, message: str = RATE_LIMITED) -> None:
        super().__init__(message)


# ---------------------------------------------------------------------------------------------
# Autorisation (une fois, sur le Mac de Ben)
# ---------------------------------------------------------------------------------------------


class AuthFlow:
    """Le parcours d'autorisation d'une application de bureau (RFC 8252 : boucle locale + PKCE)."""

    def __init__(self, client_id: str, client_secret: str, port: int) -> None:
        self.client_id, self.client_secret, self.port = client_id, client_secret, port
        self.state = secrets.token_urlsafe(24)
        self.verifier = secrets.token_urlsafe(64)

    @property
    def redirect_uri(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def url(self) -> str:
        challenge = (
            base64.urlsafe_b64encode(hashlib.sha256(self.verifier.encode()).digest())
            .decode()
            .rstrip("=")
        )
        return (
            AUTH_URL
            + "?"
            + urlencode(
                {
                    "client_id": self.client_id,
                    "redirect_uri": self.redirect_uri,
                    "response_type": "code",
                    "scope": SCOPE,
                    "code_challenge": challenge,
                    "code_challenge_method": "S256",
                    "state": self.state,
                    "access_type": "offline",
                    "prompt": "consent",
                }
            )
        )

    def code_from(self, params: dict[str, list[str]]) -> str:
        if (params.get("state") or [""])[0] != self.state:
            raise AuthError("état de la redirection inattendu : autorisation abandonnée")
        if params.get("error"):
            raise AuthError(f"autorisation refusée par Google ({params['error'][0]})")
        code = (params.get("code") or [""])[0]
        if not code:
            raise AuthError("redirection sans code d'autorisation")
        return code

    def exchange(self, code: str, http: httpx.Client) -> dict:
        r = http.post(
            TOKEN_URL,
            data={
                "client_id": self.client_id,
                "client_secret": self.client_secret,
                "code": code,
                "code_verifier": self.verifier,
                "grant_type": "authorization_code",
                "redirect_uri": self.redirect_uri,
            },
        )
        if r.status_code != 200:
            raise AuthError(
                f"échange du code refusé par Google ({r.json().get('error', r.status_code)})"
            )
        data = r.json()
        if not data.get("refresh_token"):
            raise AuthError("Google n'a pas rendu de jeton de rafraîchissement")
        check_scope(str(data.get("scope", "")))
        return {
            "refresh_token": data["refresh_token"],
            "scope": data["scope"],
            "obtained_at": datetime.now(UTC).isoformat(),
        }


def check_scope(granted: str) -> None:
    """Le jeton ne doit donner QUE la lecture : autre chose, il est refusé."""
    scopes = set(granted.split())
    if scopes != {SCOPE}:
        raise AuthError("le jeton doit donner la lecture seule (gmail.readonly) et rien d'autre")


def authorize(client: dict, *, open_browser: bool = True) -> dict:
    """Ouvre la page de Google, attend la redirection sur 127.0.0.1, rend le jeton."""
    received: dict[str, list[str]] = {}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802 — nom imposé par http.server
            received.update(parse_qs(urlsplit(self.path).query))
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            self.wfile.write("Kairo : autorisation reçue, tu peux fermer cet onglet.".encode())

        def log_message(self, *_a) -> None:  # rien dans le terminal (le code est dans l'URL)
            return

    server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
    flow = AuthFlow(client["client_id"], client["client_secret"], server.server_address[1])
    thread = threading.Thread(target=server.handle_request, daemon=True)
    thread.start()
    print("Ouvre cette adresse si le navigateur ne s'ouvre pas :\n" + flow.url())
    if open_browser:
        webbrowser.open(flow.url())
    thread.join(timeout=300)
    server.server_close()
    if not received:
        raise AuthError("pas de réponse de Google en 5 minutes")
    with httpx.Client(timeout=TIMEOUT_S) as http_client:
        return flow.exchange(flow.code_from(received), http_client)


def load_client(path: Path = CLIENT_FILE) -> dict:
    """Le client OAuth téléchargé de la console Google (« application de bureau »)."""
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise AuthError(f"client OAuth introuvable ou illisible : {path}") from exc
    inner = raw.get("installed") or raw
    if not inner.get("client_id") or not inner.get("client_secret"):
        raise AuthError(f"{path} n'est pas un client « application de bureau »")
    return {"client_id": inner["client_id"], "client_secret": inner["client_secret"]}


def save_token(path: Path, token: dict) -> None:
    """Écrit le jeton lisible par Ben seul (0600), jamais dans le dépôt."""
    path = Path(path).expanduser().resolve()
    if path == REPO_ROOT or REPO_ROOT in path.parents:
        raise AuthError("le jeton Gmail ne s'écrit jamais dans le dépôt")
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(token, f)
    os.chmod(path, 0o600)


def load_token(path: Path = TOKEN_FILE) -> dict:
    try:
        token = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise AuthError("boîte non connectée : lance `uv run python mail_sync.py auth`") from exc
    if not token.get("refresh_token"):
        raise AuthError("jeton Gmail incomplet : lance `uv run python mail_sync.py auth`")
    return token


def revoke(token: dict, http: httpx.Client) -> None:
    http.post(REVOKE_URL, data={"token": token["refresh_token"]})


# ---------------------------------------------------------------------------------------------
# Lecture
# ---------------------------------------------------------------------------------------------


class Budget:
    """Les unités de quota d'UNE boîte : un seau de `burst` unités qui se remplit à
    `per_minute` par minute ; un appel attend d'avoir les siennes. `clock` et `sleep` se
    remplacent dans les tests (aucune vraie attente)."""

    def __init__(
        self,
        per_minute: int = UNITS_PER_MINUTE,
        burst: int = BURST,
        *,
        clock=time.monotonic,
        sleep=time.sleep,
    ) -> None:
        self.rate = per_minute / 60.0
        self.burst = float(burst)
        self.level = float(burst)
        self.clock, self.sleep = clock, sleep
        self.at = clock()
        self.waited_s = 0.0

    def pause(self, seconds: float) -> None:
        if seconds > 0:
            self.sleep(seconds)
            self.waited_s += seconds

    def take(self, units: int) -> None:
        now = self.clock()
        self.level = min(self.burst, self.level + (now - self.at) * self.rate)
        self.at = now
        if self.level < units:
            wait = (units - self.level) / self.rate
            self.pause(wait)
            self.level, self.at = float(units), now + wait
        self.level -= units

    def drain(self) -> None:
        """Google vient de dire « débit dépassé » : le seau repart de zéro."""
        self.level = 0.0
        self.at = self.clock()


def throttled(r: httpx.Response) -> bool:
    """Une réponse « débit dépassé » : 429, ou 403 dont la raison le dit (format documenté par
    Google : `error.errors[].reason`, ou `error.details[].reason` d'un ErrorInfo). Un autre 403
    (`insufficientPermissions`, `dailyLimitExceeded`…) garde son sens."""
    if r.status_code == 429:
        return True
    if r.status_code != 403:
        return False
    try:
        error = r.json().get("error")
    except (ValueError, AttributeError):
        return False
    if not isinstance(error, dict):
        return False
    items = [*(error.get("errors") or []), *(error.get("details") or [])]
    reasons = {str(e.get("reason")) for e in items if isinstance(e, dict)}
    return bool(reasons & RATE_REASONS)


def retry_after(r: httpx.Response) -> float | None:
    """L'en-tête Retry-After en secondes (nombre, ou date HTTP), borné ; None s'il n'y en a pas."""
    value = (r.headers.get("retry-after") or "").strip()
    if not value:
        return None
    try:
        seconds = float(value)
    except ValueError:
        try:
            seconds = (parsedate_to_datetime(value) - datetime.now(UTC)).total_seconds()
        except (TypeError, ValueError):
            return None
    return min(max(seconds, 0.0), RETRY_AFTER_MAX_S)


class Mailbox:
    """L'API Gmail pour UNE boîte, en lecture seule, dans son budget d'unités."""

    def __init__(
        self,
        token: dict,
        client: dict,
        http: httpx.Client | None = None,
        *,
        budget: Budget | None = None,
        jitter=random.random,
    ) -> None:
        self.token, self.client = token, client
        self.http = http or httpx.Client(timeout=TIMEOUT_S)
        self.budget = budget or Budget()
        self.jitter = jitter
        self._access: str | None = None
        # La mesure d'une passe (des nombres seulement) : appels par sorte, unités, attentes.
        self.calls: Counter[str] = Counter()
        self.units = 0
        self.throttled = 0

    def _bearer(self) -> str:
        if self._access is None:
            r = self.http.post(
                TOKEN_URL,
                data={
                    "client_id": self.client["client_id"],
                    "client_secret": self.client["client_secret"],
                    "refresh_token": self.token["refresh_token"],
                    "grant_type": "refresh_token",
                },
            )
            if r.status_code != 200:
                raise AuthError(
                    "autorisation Gmail expirée ou retirée : "
                    "relance `uv run python mail_sync.py auth`"
                )
            self._access = r.json()["access_token"]
        return self._access

    def _get(self, path: str, params: dict | list, kind: str) -> dict:
        """Un GET dans le budget. « Débit dépassé » ou panne passagère : attente exponentielle
        avec gigue (Retry-After s'il est donné), puis reprise ; au bout de RETRIES attentes,
        `RateLimited` (ou l'erreur de la panne, comme avant)."""
        for attempt in range(RETRIES + 1):
            self.budget.take(UNITS[kind])
            self.calls[kind] += 1
            self.units += UNITS[kind]
            r = self.http.get(
                f"{API}{path}", params=params, headers={"Authorization": f"Bearer {self._bearer()}"}
            )
            if r.status_code == 401:
                raise AuthError(
                    "autorisation Gmail refusée : relance `uv run python mail_sync.py auth`"
                )
            limited = throttled(r)
            if not limited and r.status_code not in TRANSIENT:
                r.raise_for_status()
                return r.json()
            if attempt == RETRIES:
                break
            if limited:
                self.throttled += 1
                self.budget.drain()
            wait = retry_after(r)
            if wait is None:
                wait = min(BACKOFF_MAX_S, 2.0**attempt)
            self.budget.pause(wait + self.jitter())
        if limited:
            raise RateLimited()
        r.raise_for_status()
        return r.json()

    # Jusqu'à 2 000 identifiants par requête (4 pages, 20 unités) : à 200, une requête plus large
    # perdait ses messages les plus ANCIENS (Gmail rend les plus récents d'abord) et le curseur
    # passait par-dessus (brief du 04/11).
    def list_ids(self, query: str, limit: int = 2000) -> list[str]:
        ids: list[str] = []
        page: str | None = None
        while len(ids) < limit:
            # Jusqu'à 500 par page (maximum de l'API) : une page coûte 5 unités, quelle que soit
            # sa taille.
            params = {"q": query, "maxResults": min(500, limit - len(ids))}
            if page:
                params["pageToken"] = page
            data = self._get("/messages", params, "list")
            ids += [
                m["id"] for m in data.get("messages") or [] if isinstance(m, dict) and m.get("id")
            ]
            page = data.get("nextPageToken")
            if not page:
                break
        return ids

    def head(self, message_id: str) -> Message:
        """Le message réduit à ses en-têtes (20 unités au lieu de 60) : assez pour le trier et
        le reconnaître ; `get` le lit en entier ensuite, s'il le faut."""
        params = [("format", "metadata"), *(("metadataHeaders", h) for h in HEAD)]
        return message_of(self._get(f"/messages/{message_id}", params, "metadata"))

    def get(self, message_id: str) -> Message:
        return message_of(self._get(f"/messages/{message_id}", {"format": "full"}, "full"))

    def usage(self) -> dict:
        """La mesure de ce que la boîte a coûté (des nombres, pour le journal du worker)."""
        return {
            "calls": dict(self.calls),
            "units": self.units,
            "throttled": self.throttled,
            "waited_s": round(self.budget.waited_s, 1),
        }


# Les objets qui parlent d'une candidature (migration 176) : la seule façon de trouver l'accusé
# d'un employeur qui écrit de SON domaine, que Kairo ne connaît pas encore. Promotions, réseaux
# sociaux et forums sont exclus de cette requête-là ; le code relit ensuite chaque objet
# (`found.candidate`) avant tout appel au modèle.
FOUND_SUBJECTS = (
    "application", "applications", "applying", "applied", "candidature", "postulation",
    "bewerbung", "interview", "entretien", "assessment", '"coding challenge"', '"online test"',
    '"test en ligne"', '"next steps"',
)  # fmt: skip


def _chunks(base: str, atoms: list[str]) -> list[str]:
    out: list[str] = []
    chunk: list[str] = []
    for atom in atoms:
        if chunk and len(base) + len(" ".join([*chunk, atom])) + 2 > MAX_QUERY:
            out.append(base + "{" + " ".join(chunk) + "}")
            chunk = []
        chunk.append(atom)
    if chunk:
        out.append(base + "{" + " ".join(chunk) + "}")
    return out


def queries(
    candidates: list[Candidate],
    since: datetime,
    until: datetime | None = None,
    *,
    found: bool = False,
) -> list[str]:
    """Les requêtes Gmail qui ne ramènent que des messages de recruteurs possibles — et, pour
    trouver les candidatures que Kairo ne connaît pas (`found`), ceux dont l'objet parle d'une
    candidature. `until` borne la fenêtre (rattrapage des mois passés)."""
    atoms: list[str] = [
        f"from:{d}"
        for d in sorted(
            platforms.APPLICANT_TRACKING
            | set(platforms.TEST_PLATFORMS)
            | platforms.SCHEDULING
            | set(platforms.HOSTED_ATS)
        )
    ]
    atoms += [
        f"from:{local}@{dom}"
        for dom, locals_ in sorted(platforms.RELAYS.items())
        for local in sorted(locals_)
    ]
    names: set[str] = set()
    domains: set[str] = set()
    senders: set[str] = set()
    for c in candidates:
        if c.senders:  # demande à un labo : l'adresse saisie, rien d'autre (211)
            senders |= set(c.senders)
            continue
        for key in c.keys:
            if len(compact(key)) >= 3:
                names.add(key)
        host = urlsplit(c.url).hostname if c.url else None
        reg = platforms.registrable(host or "")
        if host and reg and not platforms.is_platform(host) and reg not in platforms.NOT_EMPLOYER:
            domains.add(reg)
    atoms += [f"from:{compact(k)}" for k in sorted(names)]
    atoms += [f"from:{d}" for d in sorted(domains)]
    atoms += [f"from:{a}" for a in sorted(senders)]
    atoms += [f'subject:"{k}"' for k in sorted(names) if " " in k]
    window = f"after:{int(since.timestamp())} " + (
        f"before:{int(until.timestamp())} " if until else ""
    )
    base = window + "-in:sent -in:drafts -in:chats -in:spam -in:trash "
    out = _chunks(base, atoms)
    if found:
        extra = "-category:promotions -category:social -category:forums "
        out += _chunks(base + extra, [f"subject:{w}" for w in FOUND_SUBJECTS])
    return out


def _header(headers: list[dict], name: str) -> str:
    for h in headers:
        if str(h.get("name", "")).lower() == name.lower():
            return str(h.get("value", ""))
    return ""


def _all_headers(headers: list[dict], name: str) -> list[str]:
    return [
        str(h.get("value", "")) for h in headers if str(h.get("name", "")).lower() == name.lower()
    ]


def _decode(data: str) -> str:
    padded = data + "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(padded.encode()).decode("utf-8", errors="replace")


def _bodies(part: dict, out: dict[str, str]) -> None:
    mime = str(part.get("mimeType", "")).lower()
    data = (part.get("body") or {}).get("data")
    if data and mime in ("text/plain", "text/html") and mime not in out:
        out[mime] = _decode(data)
    for sub in part.get("parts") or []:
        if isinstance(sub, dict):
            _bodies(sub, out)


def authenticated(results: list[str], sender_domain: str) -> bool | None:
    """Ce que Google a constaté à la réception (DMARC, ou DKIM aligné) ; None s'il n'a rien dit.

    Seul le PREMIER en-tête `Authentication-Results` compte, et seulement s'il est de
    `mx.google.com` : Google pose le sien en tête ; ceux qui suivent viennent du message lui-même
    et peuvent être forgés (revue de sécurité du 20/10). DMARC doit nommer le domaine de l'adresse.
    """
    if not results:
        return None
    value = results[0]
    if value.split(";", 1)[0].strip().lower() != "mx.google.com":
        return None
    mine = platforms.registrable(sender_domain)
    text = value.lower()
    dmarc = re.search(r"dmarc=(\w+)[^;]*?header\.from=([a-z0-9.-]+)", text)
    if dmarc and platforms.registrable(dmarc[2]) == mine:
        if dmarc[1] == "pass":
            return True
        if dmarc[1] == "fail":
            return False
    for m in re.finditer(r"dkim=(\w+)[^;]*?header\.(?:i=@?|d=)([a-z0-9.-]+)", text):
        if m[1] == "pass" and platforms.registrable(m[2]) == mine:
            return True
    if re.search(r"dkim=fail", text) and not re.search(r"dkim=pass", text):
        return False
    return None


def message_of(api: dict) -> Message:
    """Une réponse `users.messages.get` → le message à lire (format=full), ou ses seuls en-têtes
    (format=metadata : texte et liens vides, authentification non dite)."""
    payload = api.get("payload") or {}
    headers = [h for h in payload.get("headers") or [] if isinstance(h, dict)]
    name, address = parseaddr(_header(headers, "From"))
    bodies: dict[str, str] = {}
    _bodies(payload, bodies)
    html = bodies.get("text/html", "")
    text = bodies.get("text/plain") or plain_text(html)
    links = links_of(html, text)
    received = datetime.fromtimestamp(int(api.get("internalDate") or 0) / 1000, tz=UTC)
    sender = address.strip().lower()
    return Message(
        channel="gmail",
        message_id=_header(headers, "Message-ID") or f"gmail:{api.get('id', '')}",
        received_at=received,
        sender=sender,
        display_name=name.strip(),
        subject=_header(headers, "Subject").strip(),
        text=without_quoted(text),
        links=links,
        authenticated=authenticated(
            _all_headers(headers, "Authentication-Results"),
            sender.rsplit("@", 1)[-1] if "@" in sender else "",
        ),
        ref=str(api.get("id") or ""),
    )
