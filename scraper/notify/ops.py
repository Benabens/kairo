"""Les e-mails techniques au propriétaire (échec d'une passe planifiée, veille des modèles) et
l'e-mail « Reconnecte Gmail » d'un compte, sur le gabarit commun. Expéditeur des e-mails
techniques : KAIRO_OPS_FROM (« Kairo (ops) <ops@kairocareer.app> »), à défaut KAIRO_ALERT_FROM."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from datetime import UTC, datetime

from notify import facts
from notify.render import app_url, copy, fill, template

DEFAULT_FROM = "Kairo <onboarding@resend.dev>"  # sans domaine vérifié (Resend)


@dataclass(frozen=True, slots=True)
class Item:
    """Un élément d'un e-mail technique : l'étape, puis ses lignes."""

    label: str
    lines: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class Mail:
    subject: str
    text: str
    html: str
    headers: dict[str, str] = field(default_factory=dict)


def ops_from() -> str:
    return os.environ.get("KAIRO_OPS_FROM") or os.environ.get("KAIRO_ALERT_FROM") or DEFAULT_FROM


def kairo_from() -> str:
    return os.environ.get("KAIRO_ALERT_FROM") or DEFAULT_FROM


def ops_mail(
    subject: str,
    *,
    title: str,
    why: str,
    items: list[Item] | tuple[Item, ...] = (),
    paragraphs: list[str] | tuple[str, ...] = (),
    button: tuple[str, str] | None = None,
    note: str = "",
    now: datetime | None = None,
) -> Mail:
    """Titre, une phrase « pourquoi », les éléments, une action au plus, une note de pied."""
    c = copy()["ops"]
    day = facts.day_label((now or datetime.now(UTC)).date())
    body = [
        fill(
            template("ops_item.html"),
            {
                "label": it.label,
                "lines_html": "".join(
                    fill(template("ops_line.html"), {"text": line}) for line in it.lines
                ),
            },
        )
        for it in items
    ]
    body += [fill(template("ops_para.html"), {"text": p}) for p in paragraphs]
    html = fill(
        template("ops.html"),
        {
            "preheader": why,
            "aside": day,
            "title": title,
            "why": why,
            "body_html": "".join(body),
            "button_html": fill(
                template("ops_button.html"), {"label": button[0], "href": button[1]}
            )
            if button
            else "",
            "note": note,
        },
    )
    text = [title, "", why, ""]
    for it in items:
        text += [it.label, *(f"  {line}" for line in it.lines), ""]
    text += [*(f"{p}\n" for p in paragraphs)]
    if button:
        text += [f"{button[0]} : {button[1]}", ""]
    if note:
        text.append(note)
    text.append(c["footer"])
    return Mail(subject, "\n".join(text), html)


def railway_button() -> tuple[str, str]:
    return "Ouvrir les journaux Railway", copy()["ops"]["railway"]


def gmail_mail() -> Mail:
    """« Reconnecte Gmail à Kairo » (Courrier) : à l'adresse du compte, expéditeur kairo@."""
    g = copy()["gmail"]
    url = f"{app_url()}/courrier"
    html = fill(template("gmail.html"), {"courrier_url": url})
    text = "\n".join(
        [g["title"], "", g["why"], "", g["detail"], "", f"{g['cta']} : {url}", "", g["footer"]]
    )
    return Mail(g["subject"], text, html)
