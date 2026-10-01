"""« Candidater » — exécuteur LOCAL (Playwright, fenêtre visible, profil navigateur dédié).

    uv run python apply_runner.py                  # DRY-RUN (défaut) : remplit, capture, 0 envoi
    uv run python apply_runner.py --application <uuid>   # un dossier précis
    uv run python apply_runner.py --keep-open 120  # dry-run : fenêtre ouverte N s après remplissage
    uv run python apply_runner.py --headless       # dry-run sans fenêtre (rien ne prend l'écran)
    uv run python apply_runner.py --send --max 5   # ENVOI RÉEL (jamais par défaut) : capture avant,
                                                   # hash vérifié, plafond quotidien

Ne prend que `apply_status = approved`. Profil navigateur : ~/.kairo/browser-profile
(jamais le Chrome principal). CAPTCHA, champ introuvable, erreur de validation, écart
entre ce qui est saisi et le dossier validé (hash) → `needs_human` + notification macOS,
fenêtre laissée ouverte, rien n'est envoyé. Après un envoi réel : capture de la
confirmation, `submitted`, carte Pipeline → « Candidaté » avec la date.

Réponses sensibles (décision de Ben, 01/10/2026) : une question fermée est saisie avec
la réponse du dossier (donnée dans l'app, sinon pré-remplie depuis apply/profile.yaml) ;
une question ouverte, avec le profil local lu à l'instant. Aucune ne va dans le journal
ni dans le rapport d'essai, qui n'en garde que le statut.

Chaque essai écrit un RAPPORT PAR CHAMP dans le dossier (`dossier.runner`, lu par l'app :
« Pas dans la liste du formulaire », « Introuvable sur la page »…, avec les options
relevées sur la page quand aucune ne correspond). Les messages techniques (exceptions
Playwright) restent dans le journal et `apply/captures/*-report.json`, jamais à l'écran.
Un dossier préparé avec un ancien profil local est refusé : `apply_plan.py --refresh`.
"""

from __future__ import annotations

import argparse
import contextlib
import json
import re
import subprocess
import time
import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from dotenv import load_dotenv

import db
from apply import profile as prof
from apply.planner import dossier_hash, is_closed_sensitive

ROOT = Path(__file__).resolve().parent
CAPTURES = ROOT.parent / "apply" / "captures"
BROWSER_PROFILE = Path.home() / ".kairo" / "browser-profile"
DEFAULT_MAX_PER_DAY = 5
_SELECT = "id,opportunity_id,status,apply_status,dossier,dossier_hash,captures,submitted_at"


def notify(title: str, text: str) -> None:
    # La notification est un confort : un échec (osascript absent…) ne bloque rien.
    with contextlib.suppress(Exception):
        subprocess.run(
            ["osascript", "-e", f'display notification "{text}" with title "{title}"'],
            check=False,
            capture_output=True,
            timeout=5,
        )


def log(msg: str) -> None:
    print(f"[{datetime.now():%H:%M:%S}] {msg}", flush=True)


# --------------------------------------------------------------------------- #
# Valeurs sensibles (décision de Ben, 01/10/2026)
# --------------------------------------------------------------------------- #
def sensitive_value(field: dict, profile: dict) -> str | None:
    """Réponse à saisir pour un champ sensible ; None = rien à saisir, champ signalé.

    Question FERMÉE (Oui / Non, liste) : celle du dossier, c'est-à-dire ce que Ben lit
    et valide dans la fiche — sa réponse donnée dans l'app, sinon le défaut pré-rempli
    depuis apply/profile.yaml à la préparation — et seulement si c'est une option du
    formulaire. Question OUVERTE : le profil local, lu maintenant (jamais en base)."""
    if is_closed_sensitive(field):
        value = field.get("value")
        return value if isinstance(value, str) and value in field["options"] else None
    return prof.sensitive_answer(field["label"], profile)


def problem_text(field: dict, exc: Exception) -> str:
    """Première ligne d'une erreur, pour le journal et le rapport local — jamais celle
    d'un champ sensible : le message d'un navigateur peut citer la valeur saisie."""
    if field.get("kind") == "sensitive":
        return "le remplissage a échoué"
    return (str(exc).splitlines() or [type(exc).__name__])[0]


# --------------------------------------------------------------------------- #
# Remplissage
# --------------------------------------------------------------------------- #
# Ids/names vus sur les job boards Greenhouse personnalisés, par rôle sémantique
# (dossier.fields[].role, posé par le planificateur). Le formulaire standard
# utilise les noms de l'API (first_name, question_<id>…), essayés en premier.
ROLE_ALIASES: dict[str, tuple[str, ...]] = {
    "first_name": ("first_name",),
    "last_name": ("last_name",),
    "preferred_name": ("preferred_name",),
    "email": ("email",),
    "university_email": ("university_email", "school_email"),
    "phone": ("phone-number", "phone_number", "phone"),
    "linkedin": ("linkedin_profile", "linkedin", "linkedin_url"),
    "github": ("github", "github_profile", "github_url"),
    "website": ("website", "portfolio", "personal_website"),
    "employer": ("current_position", "current_employer", "employer"),
    "resume": ("resume", "resume_file"),
    "cover_letter": ("cover_letter",),
    "comments": ("comments", "additional_information", "extra"),
    "education_level": ("education_level", "degree", "degree_level"),
    "student": ("student",),
    "interviewed": ("interviewed", "interviewed_before"),
    "recruiting_timelines": ("recruiting_timelines",),
    "visitor_visa": ("visitor_visa",),
    "hear_about": ("source", "how_did_you_hear"),
    "school": ("college", "school", "university"),
    "major": ("major", "field_of_study"),
    "grad_year": ("ft_employment_start_year", "graduation_year", "grad_year", "degree_end_year"),
    "degree_start": ("degree_start_year", "undergrad_start_year", "start_year"),
    "high_school_year": ("high_school_grad_year",),
    "pronouns": ("pronouns",),
}


class NoOption(RuntimeError):
    """Aucune option de la liste ne correspond : rien n'est choisi, Ben choisit dans l'app."""

    def __init__(self, wanted: str, options: list[str]) -> None:
        super().__init__(f"aucune option ne correspond à {wanted!r}")
        self.options = options


# Statuts d'un champ dans le rapport d'essai (lus par l'app, lib/dossier.ts).
FIELD_FILLED = "filled"
FIELD_NO_OPTION = "no_option"
FIELD_NOT_FOUND = "not_found"
FIELD_ERROR = "error"
FIELD_MISMATCH = "mismatch"
FIELD_SENSITIVE_MISSING = "sensitive_missing"
FIELD_SAME_TARGET = "same_target"
MAX_FORM_OPTIONS = 4000


class FormFiller:
    def __init__(self, page, *, profile: dict | None = None, log=log) -> None:
        self.page = page
        self.log = log
        self.profile = profile or {}
        self.filled: dict[str, object] = {}
        self.missing: list[str] = []
        self.problems: list[str] = []
        # Rapport par champ (clé du dossier → statut, valeur essayée, options…).
        self.report: dict[str, dict] = {}
        # Élément de page déjà rempli → clé du champ qui l'a rempli (deux questions du
        # dossier peuvent viser la même liste, ex. « college » chez Jane Street).
        self.targets: dict[str, str] = {}

    def note(self, field: dict, status: str, value=None, **extra) -> None:
        # Champ sensible : le rapport (écrit en base, lu par l'app) ne garde QUE le statut —
        # ni valeur, ni option retenue, ni options : rien qui trahisse la réponse.
        if field.get("kind") == "sensitive":
            self.report[field["key"]] = {"status": status}
            return
        # La valeur essayée n'est gardée que pour un problème : l'app s'en sert pour savoir
        # si Ben l'a corrigée depuis (sinon le dossier la porte déjà).
        entry = {"status": status, **extra}
        if status not in (FIELD_FILLED, FIELD_SAME_TARGET) and value is not None:
            entry["value"] = value
        self.report[field["key"]] = entry

    def _candidates(self, field: dict) -> list[str]:
        base = field["field_name"].rstrip("[]")
        role = field.get("role") or ""
        sels = [
            f"#{base}",
            f"[name='job_application[{base}]']",
            f"[name='{base}']",
            f"[id^='{base}']",
        ]
        # Formulaires PERSONNALISÉS (ex. Jane Street) : ids propres au site, par rôle.
        for alias in ROLE_ALIASES.get(role, ()):
            sels += [f"#{alias}", f"[name='{alias}']"]
        return sels

    def _locate(self, field: dict):
        """Élément du formulaire : d'abord un élément VISIBLE, sinon un <input hidden> de liste
        déroulante « maison » (.dropdown-selection), sinon le libellé."""
        hidden_fallback = None
        for sel in self._candidates(field):
            loc = self.page.locator(sel)
            try:
                n = loc.count()
            except Exception:  # noqa: BLE001
                continue
            for i in range(min(n, 4)):
                el = loc.nth(i)
                try:
                    itype = (el.get_attribute("type") or "").lower()
                    if itype != "hidden":
                        return el
                    if hidden_fallback is None and "dropdown-selection" in (
                        el.get_attribute("class") or ""
                    ):
                        hidden_fallback = el
                except Exception:  # noqa: BLE001
                    continue
        if hidden_fallback is not None:
            return hidden_fallback
        try:
            loc = self.page.get_by_label(field["label"], exact=False).first
            if loc.count():
                return loc
        except Exception:  # noqa: BLE001
            pass
        return None

    def _select_native(self, loc, values: list) -> None:
        """<select> natif. Masqué par « chosen » (#<id>_chosen) : on ouvre le widget et on
        clique l'option, pour que l'UI ET le select reflètent le choix ; sinon select_option."""
        sel_id = loc.get_attribute("id") or ""
        chosen = self.page.locator(f"#{sel_id}_chosen") if sel_id else None
        if chosen is not None and chosen.count():
            chosen.locator("a.chosen-single, .chosen-choices").first.click()
            self.page.wait_for_timeout(250)
            search = chosen.locator(".chosen-search-input").first
            if search.count():
                search.fill(str(values[0]))
                self.page.wait_for_timeout(250)
            option = chosen.locator("li.active-result", has_text=str(values[0])).first
            if option.count():
                option.click()
                return
            self.page.keyboard.press("Escape")
        loc.select_option(label=[str(v) for v in values], force=True)
        loc.evaluate("el => { el.dispatchEvent(new Event('change', {bubbles: true})); }")

    def _close_dropdowns(self) -> None:
        """Referme une liste « maison » restée ouverte : Échap et Tab ne le font pas (vérifié
        sur Jane Street), un clic synthétique sur <body> si (aucun lien ni case touché)."""
        with contextlib.suppress(Exception):
            if self.page.locator(".standard-dropdown.open").count():
                self.page.evaluate("() => document.body.click()")
                self.page.wait_for_timeout(250)

    def _dropdown_custom(self, hidden_loc, value, role: str = "") -> str:
        """Liste « maison » Greenhouse (Jane Street) : .standard-dropdown > .preview-box (input
        hidden .dropdown-selection) + .search-box > .dropdown-search-input +
        li[data-dropdown-selection] (préchargées). On compare la valeur (et ses alias du
        profil) à TOUTES les options, normalisées ; jamais de sous-chaîne. Aucune → NoOption
        avec la liste, rien n'est choisi."""
        box = hidden_loc.locator("xpath=..")  # .preview-box
        widget = box.locator("xpath=..")  # .standard-dropdown
        options = [
            o
            for o in widget.locator("li[data-dropdown-selection]").evaluate_all(
                "ls => ls.map(l => l.getAttribute('data-dropdown-selection') || '')"
            )
            if o.strip()
        ]
        wanted = prof.variants(str(value).strip(), prof.aliases_for(role, self.profile))
        target = prof.best_option(options, wanted)
        if target is None:
            raise NoOption(str(value), options[:MAX_FORM_OPTIONS])
        self._close_dropdowns()
        box.click(timeout=8000)
        self.page.wait_for_timeout(250)
        search = widget.locator(".dropdown-search-input").first
        if search.count():
            search.press_sequentially(target[:24], delay=15)
            self.page.wait_for_timeout(300)
        # Option EXACTE (attribut égal), cliquée par le DOM : le clic Playwright échoue sur
        # ces <li> (jugés invisibles pendant le filtrage).
        clicked = widget.evaluate(
            """(w, t) => { const li = [...w.querySelectorAll('li[data-dropdown-selection]')]
                              .find(l => l.getAttribute('data-dropdown-selection') === t);
                           if (!li) return false; li.click(); return true; }""",
            target,
        )
        self.page.wait_for_timeout(300)
        self._close_dropdowns()
        if not clicked or (hidden_loc.input_value() or "").strip() != target:
            raise RuntimeError(f"liste « maison » : l'option {target!r} n'a pas été retenue")
        return target

    def fill(self, field: dict, value) -> None:
        loc = self._locate(field)
        if loc is None:
            self.missing.append(field["label"])
            self.note(field, FIELD_NOT_FOUND, value)
            self.log(f"    ? introuvable : {field['label']}")
            return
        t = field["type"]
        try:
            target_id = loc.evaluate(
                "el => el.name || el.id || (el.closest('[id]') || {}).id || ''"
            )
            if target_id and target_id in self.targets:
                # Même élément de page qu'un champ précédent : on ne le ressaisit pas.
                self.note(field, FIELD_SAME_TARGET, value, of=self.targets[target_id])
                self.log(f"    = {field['label'][:50]} : même champ que {self.targets[target_id]}")
                return
            tag = loc.evaluate("el => el.tagName.toLowerCase()")
            itype = (loc.get_attribute("type") or "").lower()
            values = value if isinstance(value, list) else [value]
            chosen = None
            if t == "input_file" or itype == "file":
                loc.set_input_files(str(value))
            elif tag == "select":
                self._select_native(loc, values)
            elif itype == "hidden":
                chosen = self._dropdown_custom(loc, values[0], field.get("role") or "")
            elif itype == "radio" and str(values[0]).lower() in ("yes", "no"):
                # Paires Oui/Non stylées (input masqué) : on clique le libellé <name>-true / -false.
                radio_name = loc.get_attribute("name") or ""
                suffix = "true" if str(values[0]).lower() == "yes" else "false"
                target = self.page.locator(f"input[name='{radio_name}'][id$='-{suffix}']").first
                target_id = target.get_attribute("id") or ""
                label = self.page.locator(f"label[for='{target_id}']").first
                if label.count():
                    label.click()
                else:
                    target.check(force=True)
            elif itype in ("radio", "checkbox"):
                loc.check(force=True)
            elif t in ("multi_value_single_select", "multi_value_multi_select"):
                for v in values:
                    loc.click()
                    loc.fill(str(v))
                    self.page.keyboard.press("Enter")
            else:
                loc.fill(str(value))
            self.filled[field["key"]] = value
            if target_id:
                self.targets[target_id] = field["key"]
            # Option retenue par équivalence (alias) : dite telle quelle à Ben.
            extra = {"chosen": chosen} if chosen and chosen != str(value) else {}
            self.note(field, FIELD_FILLED, value, **extra)
            shown = "•••" if field.get("kind") == "sensitive" else str(chosen or value)[:50]
            self.log(f"    ✓ {field['label'][:50]} ← {shown}")
        except NoOption as e:
            why = "aucune option ne correspond" if field.get("kind") == "sensitive" else str(e)
            self.problems.append(f"{field['label']} : {why}")
            self.note(field, FIELD_NO_OPTION, value, options=e.options)
            self.log(f"    ✗ {field['label']} : {why} ({len(e.options)} options relevées)")
        except Exception as e:  # noqa: BLE001
            why = problem_text(field, e)
            self.problems.append(f"{field['label']} : {why}")
            self.note(field, FIELD_ERROR, value)
            self.log(f"    ✗ {field['label']} : {why}")
        finally:
            self._close_dropdowns()

    def read_back(self, fields: list[dict]) -> dict[str, str]:
        """Relit ce que l'on a rempli (contrôle « saisi = validé ») : textes, selects (libellé
        choisi) et listes « maison » (texte affiché)."""
        out: dict[str, str] = {}
        for f in fields:
            if f["key"] not in self.filled:
                continue
            loc = self._locate(f)
            if loc is None:
                continue
            try:
                tag = loc.evaluate("el => el.tagName.toLowerCase()")
                itype = (loc.get_attribute("type") or "").lower()
                if tag == "select":
                    out[f["key"]] = loc.evaluate(
                        "el => (el.options[el.selectedIndex] || {}).text?.trim() || ''"
                    )
                elif itype == "hidden":
                    out[f["key"]] = (
                        loc.locator("xpath=..").locator(".text").first.inner_text().strip()
                    )
                elif itype in ("radio", "checkbox", "file"):
                    continue
                else:
                    out[f["key"]] = loc.input_value()
            except Exception:  # noqa: BLE001
                continue
        return out


def captcha_present(page) -> bool:
    html = page.content().lower()
    return (
        "recaptcha" in html
        and page.locator("iframe[src*='recaptcha']").count() > 0
        and page.locator(".g-recaptcha, #recaptcha").count() > 0
    )


def record_step(
    client, application_id: str, step: str, *, source: str = "runner", note: str | None = None
) -> None:
    """Étape de timeline (migration 022) + colonnes dérivées ; jamais bloquant si la table
    manque."""
    try:
        client.table("application_event").insert(
            {"application_id": application_id, "step": step, "source": source, "note": note}
        ).execute()
        derived = {"current_step": step}
        if step == "sent":
            derived["next_action"] = "Relancer dans 10 jours"
            derived["next_due_at"] = (datetime.now(UTC) + timedelta(days=10)).isoformat()
        elif step == "prep_needs_human":
            derived["next_action"] = "À toi de finir l'envoi"
            derived["next_due_at"] = datetime.now(UTC).isoformat()
        client.table("application").update(derived).eq("id", application_id).execute()
    except Exception as exc:  # noqa: BLE001 — table absente ou base injoignable : pas bloquant
        log(f"  · timeline non mise à jour : {exc}")


def cookies_refused(page) -> bool:
    """Bannière cookies : l'option la plus restrictive (« Reject All » / « Refuser »),
    jamais « Accepter », AVANT toute saisie (elle recouvre le bas du formulaire)."""
    for sel in (
        "#btn-reject-all",
        "a.cc-deny",
        "button:has-text('Reject All')",
        "button:has-text('Reject all')",
        "a:has-text('Reject All')",
        "button:has-text('Refuser')",
        "button:has-text('Only necessary')",
        "button:has-text('Necessary only')",
    ):
        try:
            btn = page.locator(sel).first
            if btn.count() and btn.is_visible():
                btn.click()
                page.wait_for_timeout(400)
                return True
        except Exception:  # noqa: BLE001
            continue
    return False


def build_report(
    fields: list[dict], filler: FormFiller, actual: dict[str, str], *, captcha: bool
) -> dict:
    """Rapport d'essai par champ, écrit dans le dossier (`dossier.runner`) pour l'app."""
    by_key = dict(filler.report)
    for f in fields:
        key = f["key"]
        if (
            key in actual
            and f["kind"] not in ("sensitive", "attestation")
            and by_key.get(key, {}).get("status") == FIELD_FILLED
            and prof.normalize(actual[key])
            not in (
                prof.normalize(str(f.get("value") or "")),
                prof.normalize(str(by_key[key].get("chosen") or "")),
            )
        ):
            by_key[key] = {"status": FIELD_MISMATCH, "value": f.get("value")}
    ok = (FIELD_FILLED, FIELD_SAME_TARGET)
    problems = [k for k, v in by_key.items() if v["status"] not in ok]
    return {
        "at": datetime.now(UTC).isoformat(timespec="seconds"),
        "ok": not problems,
        "captcha": captcha,
        "problems": len(problems),
        "fields": by_key,
    }


def save_report(client, app_row: dict, report: dict, **columns) -> None:
    """Rapport dans le dossier (le hash ne couvre que les valeurs : il ne bouge pas).

    Le dossier est RELU juste avant l'écriture : une réponse que Ben corrige dans l'app
    pendant l'essai n'est pas écrasée par la copie lue au départ."""
    fresh = (
        client.table("application").select("dossier").eq("id", app_row["id"]).limit(1).execute()
    ).data
    current = (fresh[0].get("dossier") if fresh else None) or app_row.get("dossier") or {}
    dossier = dict(current)
    dossier["runner"] = report
    client.table("application").update({"dossier": dossier, **columns}).eq(
        "id", app_row["id"]
    ).execute()


def run_one(
    client, app_row: dict, *, profile: dict, send: bool, keep_open: int, headless: bool
) -> str:
    from playwright.sync_api import sync_playwright

    dossier = app_row["dossier"] or {}
    job = dossier.get("job") or {}
    fields = dossier.get("fields") or []
    if dossier_hash(dossier) != app_row.get("dossier_hash"):
        client.table("application").update(
            {
                "apply_status": "needs_human",
                "apply_error": "Le dossier a changé depuis ta validation : relis-le et valide-le.",
            }
        ).eq("id", app_row["id"]).execute()
        log("  ✗ hash différent de celui validé : rien n'est fait")
        return "needs_human"
    if dossier.get("profile_fingerprint") != prof.fingerprint(profile):
        client.table("application").update(
            {
                "apply_error": (
                    "Ton profil local a changé depuis la préparation du dossier : "
                    "il doit être re-préparé (apply_plan.py --refresh)."
                )
            }
        ).eq("id", app_row["id"]).execute()
        log("  ✗ dossier préparé avec un ancien profil local : apply_plan.py --refresh d'abord")
        return "stale"
    CAPTURES.mkdir(parents=True, exist_ok=True)
    BROWSER_PROFILE.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    prefix = CAPTURES / f"{app_row['id'][:8]}-{stamp}"
    captures: list[str] = list(app_row.get("captures") or [])
    status = "approved"
    client.table("application").update({"apply_status": "submitting" if send else "approved"}).eq(
        "id", app_row["id"]
    ).execute()

    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(
            str(BROWSER_PROFILE), headless=headless, viewport={"width": 1280, "height": 1600}
        )
        page = ctx.new_page()
        opened = None
        for url in job.get("apply_urls") or []:
            try:
                page.goto(url, wait_until="domcontentloaded", timeout=45000)
                page.wait_for_timeout(2500)
                if page.locator("#first_name, [name='job_application[first_name]']").count():
                    opened = url
                    break
            except Exception as e:  # noqa: BLE001
                log(f"  · {url} : {e}")
        if not opened:
            client.table("application").update(
                {
                    "apply_status": "needs_human",
                    "apply_error": "Formulaire introuvable sur la page de l'annonce.",
                }
            ).eq("id", app_row["id"]).execute()
            notify("Kairo — candidature", f"{job.get('company')} : formulaire introuvable")
            page.screenshot(path=str(prefix.with_name(prefix.name + "-error.png")), full_page=True)
            if keep_open:
                time.sleep(keep_open)
            ctx.close()
            return "needs_human"
        log(f"  formulaire : {opened}")
        final_url = page.url
        if str(job.get("gh_id") or "") not in final_url:
            log(
                f"  ⚠ redirigé vers {final_url} : autre annonce que celle du dossier "
                f"(gh {job.get('gh_id')})"
            )
            if send:
                client.table("application").update(
                    {
                        "apply_status": "needs_human",
                        "apply_error": "La page a redirigé vers une autre annonce : à vérifier.",
                    }
                ).eq("id", app_row["id"]).execute()
                notify("Kairo — candidature", f"{job.get('company')} : page redirigée, à vérifier")
                ctx.close()
                return "needs_human"
        if cookies_refused(page):
            log("  cookies : refusés")

        filler = FormFiller(page, profile=profile)
        for f in fields:
            kind, value = f.get("kind"), f.get("value")
            if kind in ("hidden",):
                continue
            if kind == "sensitive":
                value = sensitive_value(f, profile)
                if not value:
                    filler.missing.append(f"{f['label']} (sensible, sans réponse)")
                    filler.note(f, FIELD_SENSITIVE_MISSING)
                    continue
                if (
                    f["type"] in ("multi_value_single_select", "multi_value_multi_select")
                    and f.get("options")
                    and value not in f["options"]
                ):
                    filler.missing.append(f"{f['label']} (option absente de la liste)")
                    filler.note(f, FIELD_SENSITIVE_MISSING)
                    continue
            if kind == "attestation":
                if value is not True:
                    continue  # jamais cochée sans validation explicite de Ben
                loc = filler._locate(f)
                if loc is not None:
                    try:
                        loc.check()
                        filler.filled[f["key"]] = True
                        filler.note(f, FIELD_FILLED, True)
                    except Exception as e:  # noqa: BLE001
                        filler.problems.append(f"{f['label']} : {e}")
                        filler.note(f, FIELD_ERROR, True)
                continue
            if value in ("", None, []):
                continue
            # Le rapport ne garde JAMAIS une valeur sensible : seulement son statut (note()).
            filler.fill(f, value)
            # Confirmation d'email des formulaires personnalisés : même valeur, même source.
            if f.get("role") == "email" and page.locator("#email_confirmation").count():
                confirm = dict(
                    f,
                    key="email_confirmation",
                    field_name="email_confirmation",
                    label="Email confirmation",
                    role="",
                )
                filler.fill(confirm, value)
                filler.report.pop("email_confirmation", None)

        page.wait_for_timeout(1000)
        before = str(prefix.with_name(prefix.name + "-before.png"))
        page.screenshot(path=before, full_page=True)
        captures.append(before)
        log(f"  capture avant envoi : {before}")

        # Contrôle : ce qui est dans le formulaire = ce que Ben a validé.
        actual = filler.read_back(fields)
        report = build_report(fields, filler, actual, captcha=captcha_present(page))
        report["capture"] = Path(before).name
        report["mode"] = "send" if send else "dry-run"
        mismatches = [k for k, v in report["fields"].items() if v["status"] == FIELD_MISMATCH]
        empties = filler.missing + [
            f["label"]
            for f in fields
            if f.get("required")
            and f["key"] not in filler.filled
            and f.get("kind") not in ("hidden",)
            and report["fields"].get(f["key"], {}).get("status") != FIELD_SAME_TARGET
        ]
        log(
            f"  rempli : {len(filler.filled)} · introuvables : {len(filler.missing)} · "
            f"écarts : {len(mismatches)} · requis vides : {len(empties)} · "
            f"captcha : {report['captcha']}"
        )
        # Journal technique complet (exceptions comprises) : local, jamais à l'écran.
        (prefix.with_name(prefix.name + "-report.json")).write_text(
            json.dumps(
                report
                | {"problems_detail": filler.problems, "required_empty": empties, "url": opened},
                ensure_ascii=False,
                indent=1,
            ),
            encoding="utf-8",
        )

        blocked = bool(mismatches or filler.problems or report["captcha"] or empties)
        if not send:
            status = "approved"
            save_report(client, app_row, report, captures=captures, apply_error=None)
            log(
                "  DRY-RUN : rien n'est envoyé."
                + (f" Fenêtre ouverte {keep_open} s." if keep_open else "")
            )
            if keep_open:
                time.sleep(keep_open)
            ctx.close()
            return status
        if blocked:
            save_report(
                client,
                app_row,
                report,
                apply_status="needs_human",
                captures=captures,
                apply_error=(
                    "Protection anti-robot sur la page : à toi de finir l'envoi."
                    if report["captcha"]
                    else None
                ),
            )
            notify(
                "Kairo — candidature",
                f"{job.get('company')} : intervention nécessaire, fenêtre laissée ouverte",
            )
            log("  ✗ needs_human — fenêtre laissée ouverte (Ctrl-C pour fermer)")
            try:
                while True:
                    time.sleep(60)
            except KeyboardInterrupt:
                pass
            ctx.close()
            return "needs_human"
        # Envoi réel.
        submit = page.locator("#submit_app, button[type=submit], input[type=submit]").first
        submit.click()
        page.wait_for_timeout(4000)
        after = str(prefix.with_name(prefix.name + "-after.png"))
        page.screenshot(path=after, full_page=True)
        captures.append(after)
        ok = (
            re.search(
                r"thank you|application (has been )?(submitted|received)|merci",
                page.content(),
                re.I,
            )
            is not None
        )
        if not ok:
            client.table("application").update(
                {
                    "apply_status": "needs_human",
                    "captures": captures,
                    "apply_error": (
                        "Pas de confirmation visible après l'envoi : vérifie la fenêtre."
                    ),
                }
            ).eq("id", app_row["id"]).execute()
            notify("Kairo — candidature", f"{job.get('company')} : confirmation absente, vérifier")
            try:
                while True:
                    time.sleep(60)
            except KeyboardInterrupt:
                pass
            ctx.close()
            return "needs_human"
        now = datetime.now(UTC)
        client.table("application").update(
            {
                "apply_status": "submitted",
                "submitted_at": now.isoformat(),
                "captures": captures,
                "apply_error": None,
                "status": "applied",
                "applied_at": now.date().isoformat(),
            }
        ).eq("id", app_row["id"]).execute()
        client.table("activity").insert(
            {
                "id": str(uuid.uuid4()),
                "application_id": app_row["id"],
                "type": "status_change",
                "content": (
                    f"Candidature envoyée par Kairo (Greenhouse, {job.get('company')}) — "
                    f"capture {Path(after).name}"
                ),
            }
        ).execute()
        record_step(
            client,
            app_row["id"],
            "sent",
            source="runner",
            note=f"Envoyée par l'exécuteur ({job.get('company')})",
        )
        notify("Kairo — candidature", f"{job.get('company')} : candidature envoyée")
        log("  ✓ envoyée — Pipeline : Candidaté")
        ctx.close()
        return "submitted"


def main() -> None:
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(
        description="Remplit (et, sur demande explicite, envoie) les dossiers approuvés."
    )
    ap.add_argument(
        "--application", help="id de la candidature (sinon tous les dossiers approuvés)"
    )
    ap.add_argument(
        "--send", action="store_true", help="ENVOI RÉEL — par défaut dry-run : rien n'est envoyé"
    )
    ap.add_argument(
        "--max", type=int, default=DEFAULT_MAX_PER_DAY, help="plafond d'envois par jour"
    )
    ap.add_argument(
        "--keep-open", type=int, default=0, help="dry-run : laisser la fenêtre ouverte N secondes"
    )
    ap.add_argument("--headless", action="store_true", help="sans fenêtre (dry-run seulement)")
    args = ap.parse_args()
    if args.send and args.headless:
        ap.error("--send exige une fenêtre visible")

    profile = prof.load_profile()
    client = db.get_client()
    q = client.table("application").select(_SELECT).eq("apply_status", "approved")
    if args.application:
        q = q.eq("id", args.application)
    rows = q.execute().data
    if not rows:
        print("Aucun dossier approuvé — valide d'abord dans l'app.")
        return
    sent_today = 0
    if args.send:
        today = date.today().isoformat()
        sent_today = len(
            client.table("application")
            .select("id")
            .eq("apply_status", "submitted")
            .gte("submitted_at", today)
            .execute()
            .data
        )
    mode = "ENVOI RÉEL" if args.send else "DRY-RUN (rien n'est envoyé)"
    print(
        f"▸ {len(rows)} dossier(s) approuvé(s) — mode {mode} · "
        f"envoyés aujourd'hui : {sent_today}/{args.max}"
    )
    for row in rows:
        if args.send and sent_today >= args.max:
            print(f"  plafond quotidien atteint ({args.max}) — arrêt")
            break
        job = (row.get("dossier") or {}).get("job") or {}
        log(f"— {job.get('company')} · {job.get('title')} ({job.get('location')})")
        result = run_one(
            client,
            row,
            profile=profile,
            send=args.send,
            keep_open=args.keep_open,
            headless=args.headless,
        )
        if result == "submitted":
            sent_today += 1
    print("Terminé.")


if __name__ == "__main__":
    main()
