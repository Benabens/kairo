"""La PREUVE qu'un expéditeur écrit pour l'employeur (docs/MAILSYNC.md § 1 bis) — plainte de Ben
du 28/10/2026 : « Pinterest et plein d'autres m'ont refusé explicitement et ça n'apparaît pas ».
Les refus de pinterest.com restaient « domaine inconnu » : le domaine propre d'un employeur
n'était jamais reconnu.

Rattacher dit de quelle candidature parle un message (`attach`) ; prouver dit que l'employeur
l'a écrit, ce qui permet à Kairo d'appliquer seul. L'expéditeur est d'abord AUTHENTIFIÉ à la
réception (DMARC, ou DKIM aligné : `Message.authenticated`, vérifié par `read.verify`) ; son
domaine enregistrable (`platforms.registrable` : mail.pinterest.com → pinterest.com) doit
ensuite être, dans cet ordre :

- `platform` une plateforme de recrutement ou de test, ou un relais connu (listes fermées de
             `platforms`) — le nom de l'employeur écrit dans le message ; jamais un outil
             d'agenda (n'importe qui s'en sert) ;
- `posting`  le domaine de l'annonce, quand elle est sur le site de l'employeur ;
- `known`    un domaine dont la personne a déjà appliqué un e-mail pour cette entreprise ;
- `official` un domaine de l'entreprise relu à la main dans le dépôt : sa page carrière au
             registre (`registry.yaml` : `careers_url`, `params.domain`, `params.host`) ou un
             `mail_domains` de `top_firms.yaml` (vérifié à une source primaire) ;
- `name`     le libellé du domaine ÉGAL au nom normalisé de l'entreprise ou à un de ses alias
             explicites (Réseau du compte, noms d'une même firme de `top_firms.yaml`), mots
             collés : pinterest.com pour Pinterest, mavensecurities.com pour Maven Securities.

Jamais une preuve :
- un service grand public (gmail, outlook… `platforms.NOT_EMPLOYER`) ;
- un service qui envoie de SON domaine le texte de n'importe lequel de ses utilisateurs
  (`platforms.SHARED_SENDERS` : invitations Microsoft, notifications GitHub, messages de vendeurs
  Amazon…), même quand c'est le domaine de l'employeur ;
- pour `name` seulement : une extension que n'importe qui enregistre au nom d'une marque
  (`janestreet.careers`, `.jobs`, `.app`… — revue de sécurité du 20/10) : seules `.com`, `.net`,
  `.org`, `.edu` et les codes pays comptent ; et un libellé qui est lui-même un suffixe (`co`,
  `com` : le signe d'un suffixe public que `registrable` ne connaît pas) ;
- une inclusion (hudson-trading.com pour Hudson River Trading), un début de nom (citadel.com pour
  Citadel Securities), une ressemblance : jamais.

Ce qui reste possible (dit dans la doc) : quelqu'un qui enregistre `janestreet.ch` et signe ses
e-mails passe la règle `name`. L'effet reste annulable, et la règle `official` couvre les
employeurs du registre.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit

import yaml

from mail import platforms
from mail.text import compact, key_of

REGISTRY_PATH = Path(__file__).resolve().parents[1] / "registry.yaml"
KINDS = ("platform", "posting", "known", "official", "name")

# Les extensions où une marque ne se réserve pas d'office : seules celles-ci comptent pour `name`.
_HISTORIC = {"com", "net", "org", "edu"}
# Un libellé qui est lui-même un suffixe public : `registrable` n'a pas su lire le domaine.
_SUFFIX_WORDS = {"co", "com", "net", "org", "edu", "gov", "gouv", "ac", "or", "ne", "go", "mil"}


def _domain_of(value: str | None) -> str | None:
    """Le domaine enregistrable d'une adresse ou d'un hôte ; None si ce n'est pas celui d'un
    employeur (plateforme, service grand public, service partagé)."""
    raw = (value or "").strip().lower()
    if not raw:
        return None
    if "://" in raw:
        try:
            raw = urlsplit(raw).hostname or ""
        except ValueError:
            return None
    reg = platforms.registrable(raw)
    if (
        "." not in reg
        or platforms.is_platform(reg)
        or reg in platforms.NOT_EMPLOYER
        or reg in platforms.SHARED_SENDERS
    ):
        return None
    return reg


@dataclass(frozen=True, slots=True)
class Index:
    """Ce que le dépôt sait des entreprises : leurs domaines officiels et les noms d'une même
    firme, par clé de nom (`text.key_of`)."""

    official: dict[str, frozenset[str]] = field(default_factory=dict)
    names: dict[str, frozenset[str]] = field(default_factory=dict)

    def names_of(self, keys: Iterable[str]) -> set[str]:
        """Les clés d'une entreprise et celles que `top_firms.yaml` écrit pour la même firme."""
        out = {k for k in keys if k}
        for k in list(out):
            out |= self.names.get(k, frozenset())
        return out

    def official_of(self, keys: Iterable[str]) -> set[str]:
        """Ses domaines officiels, sous tous ses noms."""
        return {d for k in self.names_of(keys) for d in self.official.get(k, frozenset())}


def build(registry_rows: Iterable[dict], firms: Iterable) -> Index:
    """L'index, depuis les lignes du registre (activées ou non : une page carrière vérifiée reste
    celle de l'entreprise) et les firmes du catalogue."""
    official: dict[str, set[str]] = {}
    for row in registry_rows:
        key = key_of(str(row.get("company") or ""))
        params = row.get("params") or {}
        found = {_domain_of(row.get("careers_url")), _domain_of(params.get("domain"))}
        found.add(_domain_of(params.get("host")))
        official.setdefault(key, set()).update(d for d in found if d)
    names: dict[str, set[str]] = {}
    for firm in firms:
        keys = {key_of(n) for n in (firm.name, *firm.aliases)} - {""}
        for k in keys:
            names.setdefault(k, set()).update(keys)
        mail = {d for d in (_domain_of(x) for x in firm.mail_domains) if d}
        for k in keys:
            official.setdefault(k, set()).update(mail)
    return Index(
        official={k: frozenset(v) for k, v in official.items() if k and v},
        names={k: frozenset(v) for k, v in names.items()},
    )


@lru_cache(maxsize=1)
def index() -> Index:
    """L'index du dépôt, lu une fois par processus."""
    from scoring import top_firms

    with REGISTRY_PATH.open(encoding="utf-8") as handle:
        rows = list((yaml.safe_load(handle) or {}).get("sources") or [])
    return build(rows, top_firms.load().firms)


def _name_domain(reg: str) -> bool:
    """Le domaine peut-il porter la règle `name` (extension historique, libellé lisible) ?"""
    label, _, suffix = reg.partition(".")
    if not label or label in _SUFFIX_WORDS:
        return False
    historic = suffix in _HISTORIC or (len(suffix) == 2 and suffix.isalpha())
    return historic or suffix in platforms.TWO_LEVEL


def of(
    host: str,
    local: str = "",
    *,
    posting: str | None = None,
    known: Iterable[str] = (),
    official: Iterable[str] = (),
    names: Iterable[str] = (),
) -> str | None:
    """La preuve de l'employeur par le domaine `host` de l'expéditeur, ou None. `posting` :
    l'adresse de l'annonce ; `known` : les domaines appliqués par la personne ; `official` : ceux
    du dépôt ; `names` : les clés de l'entreprise et de ses alias explicites."""
    if not host:
        return None
    if platforms.is_recruiting(host) or platforms.relays_for(host, local):
        return "platform"
    reg = _domain_of(host)
    if reg is None:
        return None
    if posting and _domain_of(posting) == reg:
        return "posting"
    if reg in {platforms.registrable(d) for d in known}:
        return "known"
    if reg in set(official):
        return "official"
    label = compact(key_of(platforms.label(reg)))
    if _name_domain(reg) and any(label == compact(k) for k in names if k):
        return "name"
    return None
