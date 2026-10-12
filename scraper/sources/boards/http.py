"""Client HTTP poli, commun à tous les connecteurs « page carrière ».

Trois règles, tenues ici pour qu'aucun connecteur n'ait à y penser :

- **débit** : au plus une requête par seconde et par hôte ;
- **identité** : `KairoBot/1.0 (+https://kairocareer.app)`, jamais un navigateur déguisé ;
- **robots.txt** : lu une fois par hôte, appliqué comme le veut la RFC 9309 (la règle la
  plus précise gagne, `Allow` l'emporte à égalité). Un chemin interdit n'est jamais demandé.

Un défi anti-robot (Cloudflare, CAPTCHA) lève `Blocked` : on ne réessaie pas, on ne change
pas d'identité. La source va alors dans « non couvert, pourquoi ».
"""

from __future__ import annotations

import re
import time
from collections import Counter
from collections.abc import Callable
from typing import Any
from urllib.parse import urlsplit

import httpx

USER_AGENT = "KairoBot/1.0 (+https://kairocareer.app)"
_ROBOTS_TOKEN = "kairobot"
_RETRYABLE = frozenset({429, 500, 502, 503, 504})
_CHALLENGE_RE = re.compile(
    r"(?i)cf-chl|just a moment|challenge-platform|captcha|quick check needed"
)


class Blocked(RuntimeError):
    """La source refuse la collecte (robots.txt ou défi anti-robot) : on s'arrête là."""


def _robots_rules(text: str) -> list[tuple[str, bool]]:
    """Règles `(chemin, permis)` du groupe qui nous concerne : le nôtre, sinon `*`."""
    groups: list[tuple[list[str], list[tuple[str, bool]]]] = []
    agents: list[str] = []
    rules: list[tuple[str, bool]] = []
    in_rules = False
    for raw in text.splitlines():
        line = raw.split("#", 1)[0].strip()
        if ":" not in line:
            continue
        key, value = (part.strip() for part in line.split(":", 1))
        key = key.lower()
        if key == "user-agent":
            if in_rules:
                groups.append((agents, rules))
                agents, rules, in_rules = [], [], False
            agents.append(value.lower())
        elif key in ("allow", "disallow"):
            in_rules = True
            if value:
                rules.append((value, key == "allow"))
    groups.append((agents, rules))
    ours = [g for g in groups if any(a != "*" and a in _ROBOTS_TOKEN for a in g[0])]
    chosen = ours or [g for g in groups if "*" in g[0]]
    return [rule for _, group_rules in chosen for rule in group_rules]


def _robots_allows(rules: list[tuple[str, bool]], path: str) -> bool:
    best_length, allowed = -1, True
    for pattern, allow in rules:
        regex = re.escape(pattern).replace(r"\*", ".*")
        if regex.endswith(r"\$"):
            regex = regex[:-2] + "$"
        if re.match(regex, path) and (
            len(pattern) > best_length or (len(pattern) == best_length and allow)
        ):
            best_length, allowed = len(pattern), allow
    return allowed


class PoliteHttp:
    """Un client par passe de collecte. `requests` compte les requêtes par hôte (coût)."""

    def __init__(
        self,
        *,
        transport: httpx.BaseTransport | None = None,
        min_interval: float = 1.0,
        timeout: float = 25.0,
        retries: int = 2,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
        guard: Callable[[str], None] | None = None,
    ) -> None:
        """`guard` : appelé avec l'adresse de CHAQUE requête envoyée, redirections comprises ;
        il lève `Blocked` pour l'interdire (adresse donnée par un compte : jamais un hôte
        interne)."""

        def check(request: httpx.Request) -> None:
            if guard is not None:
                guard(str(request.url))

        self._client = httpx.Client(
            transport=transport,
            timeout=timeout,
            follow_redirects=True,
            event_hooks={"request": [check]},
            headers={
                "User-Agent": USER_AGENT,
                "Accept": "application/json,text/html;q=0.9,*/*;q=0.8",
            },
        )
        self._min_interval = min_interval
        self._retries = max(0, retries)
        self._clock = clock
        self._sleep = sleep
        self._last: dict[str, float] = {}
        self._robots: dict[str, list[tuple[str, bool]] | None] = {}
        self.requests: Counter[str] = Counter()

    def close(self) -> None:
        self._client.close()

    def __enter__(self) -> PoliteHttp:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    # -- interface ---------------------------------------------------------------------
    def get(self, url: str, *, params: dict[str, Any] | None = None) -> httpx.Response:
        return self._request("GET", url, params=params)

    def post(self, url: str, *, json: Any) -> httpx.Response:
        return self._request("POST", url, json=json)

    def json(
        self, url: str, *, params: dict[str, Any] | None = None, body: Any | None = None
    ) -> Any:
        """Réponse JSON d'un GET (ou d'un POST si `body` est donné) ; erreur HTTP = exception."""
        response = self.post(url, json=body) if body is not None else self.get(url, params=params)
        response.raise_for_status()
        return response.json()

    # -- mécanique ---------------------------------------------------------------------
    def _wait(self, host: str) -> None:
        last = self._last.get(host)
        if last is not None:
            remaining = self._min_interval - (self._clock() - last)
            if remaining > 0:
                self._sleep(remaining)
        self._last[host] = self._clock()

    def _send(self, method: str, url: str, **kwargs: Any) -> httpx.Response:
        host = urlsplit(url).netloc
        last_error: Exception | None = None
        for attempt in range(self._retries + 1):
            self._wait(host)
            self.requests[host] += 1
            try:
                response = self._client.request(method, url, **kwargs)
            except Blocked:
                raise
            except httpx.HTTPError as exc:
                last_error = exc
            else:
                if response.status_code not in _RETRYABLE or attempt == self._retries:
                    return response
                last_error = httpx.HTTPStatusError(
                    f"HTTP {response.status_code}", request=response.request, response=response
                )
            if attempt < self._retries:
                self._sleep(2.0 * (2**attempt))
        raise RuntimeError(f"{host} injoignable — {type(last_error).__name__}: {last_error}")

    def _rules(self, scheme: str, host: str) -> list[tuple[str, bool]] | None:
        """Règles de l'hôte ; None = robots.txt illisible côté serveur, donc tout interdit."""
        if host not in self._robots:
            try:
                response = self._send("GET", f"{scheme}://{host}/robots.txt")
            except RuntimeError:
                self._robots[host] = None
            else:
                if response.status_code >= 500:
                    self._robots[host] = None
                elif response.status_code >= 400:
                    self._robots[host] = []
                else:
                    self._robots[host] = _robots_rules(response.text)
        return self._robots[host]

    def _request(self, method: str, url: str, **kwargs: Any) -> httpx.Response:
        parts = urlsplit(url)
        rules = self._rules(parts.scheme, parts.netloc)
        path = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
        if rules is None:
            raise Blocked(f"{parts.netloc} : robots.txt illisible, collecte suspendue")
        if not _robots_allows(rules, path):
            raise Blocked(f"{parts.netloc} : robots.txt interdit {parts.path or '/'}")
        response = self._send(method, url, **kwargs)
        if response.status_code in (401, 403) and _CHALLENGE_RE.search(response.text[:4000]):
            raise Blocked(f"{parts.netloc} : défi anti-robot (HTTP {response.status_code})")
        return response
