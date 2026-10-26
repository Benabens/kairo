"""Candidater dans le cloud : ce qui change quand l'exécuteur ne tourne pas chez Ben.

Sur le Mac, le profil est un fichier (apply/profile.yaml), le CV un chemin local, les
captures un dossier, et le dossier en base a été écrit par Ben pour Ben. Dans le cloud :

- le profil vient de la base (`apply_profile`, migration 050), ses réponses sensibles
  d'un chiffré ouvert ici (apply/sealed.py) ; il a la FORME du fichier local, pour que le
  planificateur et l'exécuteur le lisent sans rien savoir de son origine ;
- les documents et les captures vivent dans le stockage privé, un dossier par utilisateur ;
- le dossier d'une candidature est une donnée de l'UTILISATEUR, donc non fiable : l'adresse
  du formulaire est recalculée (jamais lue) et part toujours de Greenhouse, un champ
  « fichier » ne reçoit que le document du compartiment de cet utilisateur ;
- le navigateur ne joint que de l'HTTPS public : c'est le relais de sortie
  (apply/egress.py) qui le garantit, redirections et résolution de noms comprises. Les
  règles de requête d'ici ne sont que la première ligne (où une navigation peut COMMENCER).

Rien ici n'écrit une réponse sensible dans un journal.
"""

from __future__ import annotations

import ipaddress
import re
from pathlib import Path
from urllib.parse import urlsplit

from apply import profile as prof
from apply import sealed
from apply.greenhouse import apply_urls, valid_job

BUCKET_DOCUMENTS = "apply-documents"
BUCKET_CAPTURES = "apply-captures"

# Sections du profil saisies en clair dans Réglages. `work_authorization` et `eeo` n'en
# font PAS partie : elles ne viennent que du chiffré.
PLAIN_SECTIONS = (
    "identity",
    "links",
    "skills",
    "education",
    "employment",
    "spoken_languages",
    "role_preference",
    "research",
    "availability",
    "documents",
    "application",
)
SEALED_SECTIONS = ("work_authorization", "eeo")
# Marque du chiffré : ses réponses aux questions de diversité ont été CHOISIES (Réglages ›
# Questions de diversité, décision du 13/10). Avant elle, Réglages enregistrait « ne pas
# répondre » partout sans rien demander : ce refus-là n'est pas une réponse de la personne.
EEO_EXPLICIT = "eeo_explicit"
# Documents du profil : chemin du profil → rôle du champ de formulaire qui le reçoit.
DOCUMENT_ROLES = {"documents.cv_general": "resume", "documents.cover_letter": "cover_letter"}
# Ce que l'extension du copilote sait déposer d'elle-même : fait du profil → nom du fichier dans
# le dossier du compte (`app/src/lib/copilot-documents.ts` tient les mêmes noms).
COPILOT_DOCUMENTS = {"documents.cv_general": "cv.pdf", "documents.transcript": "transcript.pdf"}
_DOCUMENT_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9 ._-]{0,79}\.pdf")

# Seuls hôtes où l'exécuteur du cloud ouvre un formulaire.
FORM_HOSTS = frozenset(
    {
        "boards.greenhouse.io",
        "job-boards.greenhouse.io",
        "boards.eu.greenhouse.io",
        "job-boards.eu.greenhouse.io",
    }
)
_BLOCKED_SUFFIXES = (".internal", ".local", ".localhost", ".lan", ".home", ".corp")


class ProfileMissing(RuntimeError):
    """Le compte n'a pas (encore) de profil candidat utilisable."""


# --------------------------------------------------------------------------- #
# Profil
# --------------------------------------------------------------------------- #
def document_name(value: object) -> str | None:
    """Nom d'un document déposé (un PDF à la racine du dossier de l'utilisateur) ; None si la
    valeur n'en est pas un — jamais un chemin, jamais un autre dossier."""
    name = str(value or "").strip()
    return name if _DOCUMENT_NAME.fullmatch(name) and ".." not in name else None


def stored_documents(client, user_id: str) -> dict[str, str]:
    """Les documents que le compte a déposés dans Kairo, fait du profil → nom. Seuls les NOMS
    sont lus : le worker n'ouvre jamais un document du copilote, c'est l'extension qui le
    dépose dans la page. Stockage muet ou injoignable : aucun document (le champ reste à la
    personne), jamais une tâche en échec."""
    try:
        listed = client.storage.from_(BUCKET_DOCUMENTS).list(str(user_id))
        names = {str(f.get("name")) for f in listed or [] if isinstance(f, dict)}
    except Exception:  # noqa: BLE001 — réseau, refus, client sans stockage : pas de document
        return {}
    return {dotted: name for dotted, name in COPILOT_DOCUMENTS.items() if name in names}


def chosen_diversity(eeo: dict, explicit: bool) -> dict:
    """Les réponses de diversité que la personne a CHOISIES : jamais une réponse vide, et —
    pour un chiffré d'avant la décision du 13/10 (`explicit` faux) — jamais le « ne pas
    répondre » que Réglages écrivait par défaut. Sans réponse, la question lui est posée."""
    return {
        k: v
        for k, v in eeo.items()
        if prof.known(v) and (explicit or not prof._DECLINE_RX.search(str(v)))
    }


def profile_from_rows(
    row: dict | None, secret: dict | None, *, user_id: str, key: bytes | None
) -> tuple[dict, dict[str, dict], dict[str, str]]:
    """(profil à la forme de profile.yaml, banque de réponses, documents déposés).

    Les réponses sensibles ne viennent QUE du chiffré : une section `eeo` glissée dans la
    partie en clair est ignorée. Sans chiffré, elles sont inconnues (champs laissés vides
    et signalés, comme « À REMPLIR » dans le fichier local)."""
    if not row:
        raise ProfileMissing("profil candidat absent : à remplir dans Réglages")
    data = row.get("data") if isinstance(row.get("data"), dict) else {}
    profile: dict = {k: data[k] for k in PLAIN_SECTIONS if k in data}
    if secret and secret.get("sealed"):
        if key is None:
            raise sealed.SealError(f"{sealed.KEY_ENV} absente")
        opened = sealed.unseal(secret["sealed"], user_id, key)
        profile.update({k: opened[k] for k in SEALED_SECTIONS if isinstance(opened.get(k), dict)})
        if "eeo" in profile:
            profile["eeo"] = chosen_diversity(profile["eeo"], opened.get(EEO_EXPLICIT) is True)
    documents = {
        dotted: name
        for dotted in DOCUMENT_ROLES
        if (name := document_name(prof.get(profile, dotted)[0]))
    }
    bank = {
        str(a["id"]): {
            "title": str(a.get("title") or a["id"]),
            "text": str(a.get("text") or "").strip(),
            "sources": ["profil"],
        }
        for a in (row.get("answers") or [])
        if isinstance(a, dict) and a.get("id") and str(a.get("text") or "").strip()
    }
    return profile, bank, documents


def load_profile(
    client, user_id: str, key: bytes | None, *, sealed_part: bool = True
) -> tuple[dict, dict[str, dict], dict[str, str]]:
    """Le profil candidat d'UN compte. `sealed_part=False` : sans ses réponses sensibles
    (elles restent inconnues), pour qui préfère un formulaire à moitié rempli à rien."""

    def one(table: str, columns: str) -> dict | None:
        rows = client.table(table).select(columns).eq("user_id", user_id).limit(1).execute().data
        return rows[0] if rows else None

    return profile_from_rows(
        one("apply_profile", "data,answers"),
        one("apply_profile_secret", "sealed") if sealed_part else None,
        user_id=user_id,
        key=key,
    )


# --------------------------------------------------------------------------- #
# Navigation : le navigateur du cloud ne sort pas de Greenhouse
# --------------------------------------------------------------------------- #
def safe_apply_urls(job: dict) -> list[str]:
    """Adresses du formulaire RECALCULÉES depuis le board et l'identifiant de l'annonce.
    `job.apply_urls` n'est jamais lu : le dossier est modifiable par son utilisateur."""
    board, gh_id = str(job.get("board") or ""), str(job.get("gh_id") or "")
    if job.get("provider") != "greenhouse" or not valid_job(board, gh_id):
        return []
    return apply_urls(board, gh_id)


def _public_host(host: str) -> bool:
    host = host.strip("[]").lower().rstrip(".")
    if not host or "." not in host or host.endswith(_BLOCKED_SUFFIXES):
        return False
    try:
        return ipaddress.ip_address(host).is_global
    except ValueError:
        # Un nom, pas une adresse. Un nom tout en chiffres est une adresse déguisée.
        return not re.fullmatch(r"[0-9a-fx.]+", host)


def request_allowed(url: str, *, navigation: bool) -> bool:
    """Le navigateur peut-il COMMENCER cette requête ?

    Navigation de la page : elle part d'un hôte de formulaire, en HTTPS. Greenhouse peut
    ensuite rediriger vers la page carrière de l'entreprise (formulaire hébergé chez elle) :
    une redirection ne repasse pas ici, c'est le relais de sortie qui la borne à l'internet
    public. Ressources de la page (scripts, styles, reCAPTCHA) : HTTPS vers un hôte public
    nommé — jamais une adresse IP, un nom interne ou un autre protocole."""
    try:
        parts = urlsplit(url)
    except ValueError:
        return False
    if parts.scheme in ("data", "blob", "about"):
        return not navigation or url == "about:blank"
    if parts.scheme != "https" or parts.username or parts.password:
        return False
    host = (parts.hostname or "").lower()
    if parts.port not in (None, 443) or not _public_host(host):
        return False
    return host in FORM_HOSTS if navigation else True


def guard_context(ctx) -> None:
    """Pose `request_allowed` sur un contexte Playwright ; téléchargements et permissions
    refusés (rien n'a à sortir de la page vers la machine)."""

    def route(route, request) -> None:
        top = request.is_navigation_request() and request.frame.parent_frame is None
        if request_allowed(request.url, navigation=top):
            route.continue_()
        else:
            route.abort("blockedbyclient")

    ctx.route("**/*", route)
    ctx.on("page", lambda page: page.on("download", lambda d: d.cancel()))


# --------------------------------------------------------------------------- #
# Stockage
# --------------------------------------------------------------------------- #
class Storage:
    """Documents (lecture) et captures (écriture) d'UN utilisateur. Le dossier de
    l'utilisateur est posé ici : aucun appelant ne fabrique un chemin de stockage."""

    def __init__(self, client, user_id: str) -> None:
        self._client = client
        self._user = str(user_id)

    def fetch_document(self, name: str, into: Path) -> Path | None:
        """Télécharge un document de l'utilisateur dans `into` ; None s'il n'existe pas ou
        si le nom n'est pas celui d'un document."""
        safe = document_name(name)
        if safe is None:
            return None
        try:
            body = self._client.storage.from_(BUCKET_DOCUMENTS).download(f"{self._user}/{safe}")
        except Exception:  # noqa: BLE001 — absent, refusé, réseau : pas de document
            return None
        if not body or bytes(body[:5]) != b"%PDF-":
            return None
        into.mkdir(parents=True, exist_ok=True)
        path = into / safe
        path.write_bytes(body)
        return path

    def put_capture(self, application_id: str, path: Path) -> str:
        """Range une capture et rend son chemin dans le compartiment ; le fichier local est
        effacé (il montre des données personnelles)."""
        ref = f"{self._user}/{application_id}/{path.name}"
        self._client.storage.from_(BUCKET_CAPTURES).upload(
            ref, path.read_bytes(), {"content-type": "image/png", "upsert": "true"}
        )
        path.unlink(missing_ok=True)
        return ref
