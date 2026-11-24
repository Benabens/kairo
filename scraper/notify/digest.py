"""Le résumé du jour (`alerts.py`) sur le gabarit commun : 5 offres au plus, les échéances de la
semaine d'abord, puis les mieux notées ; chaque ligne ouvre la fiche DANS Kairo (`/offres/<id>`),
une phrase lisible par offre (`facts`), un seul bouton (l'Inbox). L'objet est celui d'avant,
gardé par Ben au labo (24/11/2026) : « Kairo : N nouvelles offres à S ou plus », N = toutes les
offres retenues, même au-delà des 5 lignes."""

from __future__ import annotations

from datetime import date

from notify import facts
from notify.render import copy, fill, template

MAX_LISTED = 5


def subject_of(n: int, threshold: int) -> str:
    count = f"{n} nouvelle{'s' if n > 1 else ''} offre{'s' if n > 1 else ''}"
    return f"Kairo : {count} à {threshold} ou plus"


def arrange(offers: list[dict], today: date) -> tuple[list[dict], list[dict]]:
    """(clôture bientôt, mieux notées), 5 lignes en tout. `offers` : triées par note."""
    soon = [o for o in offers if facts.closing_label(facts.deadline_of(o), today)]
    soon.sort(key=lambda o: (facts.deadline_of(o), -(o.get("score") or 0)))
    soon = soon[:MAX_LISTED]
    shown = {id(o) for o in soon}
    best = [o for o in offers if id(o) not in shown][: MAX_LISTED - len(soon)]
    return soon, best


def build(
    offers: list[dict], threshold: int, app_url: str, *, today: date, unsubscribe_url: str
) -> tuple[str, str, str]:
    """(objet, texte, html) du résumé du jour."""
    c = copy()
    d, tiers = c["digest"], c["tiers"]
    soon, best = arrange(offers, today)
    listed = [*soon, *best]
    extra = len(offers) - len(listed)
    more = f"Et {extra} autre{'s' if extra > 1 else ''} dans ton Inbox." if extra > 0 else ""
    why = fill(d["whySoon" if soon else "why"], {"threshold": str(threshold)})
    inbox, settings = f"{app_url}/inbox", f"{app_url}/reglages#email-du-jour"
    sections = [(d["soon"], soon), (d["best"] if soon else None, best)]

    html_rows, text_rows = [], []
    for label, rows in sections:
        if not rows:
            continue
        if label:
            html_rows.append(fill(template("digest_label.html"), {"text": label}))
            text_rows.append(f"{label}\n")
        for o in rows:
            score = int(o.get("score") or 0)
            tier = tiers[facts.tier_of(score)]
            closing = facts.closing_label(facts.deadline_of(o), today)
            meta = " · ".join(x for x in (o.get("company") or "", facts.place_of(o)) if x)
            href = f"{app_url}/offres/{o['id']}"
            title = facts.clean_title(o.get("title") or "")
            sentence = facts.sentence_of(o)
            html_rows.append(
                fill(
                    template("digest_offer.html"),
                    {
                        "href": href,
                        "score": str(score),
                        "score_fg": tier["fg"],
                        "score_bg": tier["bg"],
                        "title": title,
                        "meta": meta,
                        "closing_html": fill(template("digest_closing.html"), {"text": closing})
                        if closing
                        else "",
                        "sentence": sentence,
                    },
                )
            )
            text_rows.append(
                f"{score} · {title}\n{meta}{f' · {closing}' if closing else ''}\n"
                f"{sentence}\n{href}\n"
            )
    if more:
        html_rows.append(fill(template("digest_more.html"), {"text": more}))
        text_rows.append(f"{more}\n")

    names = [o.get("company") or "" for o in listed[:3]]
    rest = len(offers) - len(names)
    preheader = (
        ", ".join(n for n in names if n)
        + (f" et {rest} autre{'s' if rest > 1 else ''}" if rest > 0 else "")
        + "."
    )
    html = fill(
        template("digest.html"),
        {
            "preheader": preheader,
            "date": facts.day_label(today),
            "why": why,
            "sections_html": "".join(html_rows),
            "inbox_url": inbox,
            "settings_url": settings,
            "unsubscribe_url": unsubscribe_url,
        },
    )
    text = "\n".join(
        [
            f"{d['title']} — {facts.day_label(today)}",
            why,
            "",
            "\n".join(text_rows),
            f"{d['cta']} : {inbox}",
            "",
            d["footer"],
            f"{d['settings']} : {settings}",
            f"{d['unsubscribe']} : {unsubscribe_url}",
            "",
            "Kairo, édité par Benabens",
        ]
    )
    return subject_of(len(offers), threshold), text, html
