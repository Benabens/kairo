"""« Candidater » — exécuteur LOCAL (Playwright, fenêtre visible, profil navigateur dédié).

    uv run python apply_runner.py                  # DRY-RUN (défaut) : remplit, capture, 0 envoi
    uv run python apply_runner.py --application <uuid>   # un dossier précis
    uv run python apply_runner.py --keep-open 120  # dry-run : fenêtre ouverte N s après remplissage
    uv run python apply_runner.py --headless       # dry-run sans fenêtre (rien ne prend l'écran)
    uv run python apply_runner.py --send --max 5   # ENVOI RÉEL (jamais par défaut) : capture avant,
                                                   # hash vérifié, plafond quotidien
    uv run python apply_runner.py --application <uuid> --unvalidated --headless
                                                   # dry-run d'un dossier PAS encore validé

Ne prend que `apply_status = approved` (sauf --unvalidated : dry-run seulement, statut jamais
modifié par l'essai). Profil navigateur : ~/.kairo/browser-profile
(jamais le Chrome principal). CAPTCHA, champ introuvable, erreur de validation, écart
entre ce qui est saisi et le dossier validé (hash) → `needs_human` + notification macOS,
fenêtre laissée ouverte, rien n'est envoyé. Après un envoi réel : capture de la
confirmation, `submitted`, carte Pipeline → « Candidaté » avec la date.

Réponses sensibles (décision de Ben, 01/10/2026) : une question fermée est saisie avec
la réponse du dossier (donnée dans l'app, sinon pré-remplie depuis apply/profile.yaml) ;
une question ouverte, avec le profil local lu à l'instant. Aucune ne va dans le journal
ni dans le rapport d'essai, qui n'en garde que le statut.

L'essai juge la PAGE après remplissage, pas les métadonnées de l'API (essai Jane Street du
01/10 : « écarts : 0 » sur une page fausse). Relevé de chaque champ : requis réel (attribut,
liste marquée, astérisque du libellé ou de son groupe), visible, nature, options, valeur
affichée. ÉCART = requis vide sur la page, ou valeur affichée autre que celle du dossier
(téléphone : indicatif choisi + numéro, chiffre à chiffre). Le relevé CORRIGE le dossier
(planner.apply_survey : requis / type / options réels, question de la page ajoutée en
`page:<nom>`, question facultative absente de la page retirée ; réponses de Ben jamais
touchées, copie d'avant dans `dossier_previous`) et reste dans `dossier.page` pour les
re-préparations. Téléphone à indicatif séparé : pays de l'indicatif choisi dans la liste,
numéro national dans le champ (un indicatif partagé, +1 / +44, n'est jamais deviné).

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
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from dotenv import load_dotenv

import db
import personal
from apply import profile as prof
from apply.planner import (
    apply_survey,
    dossier_hash,
    field_role,
    is_closed_sensitive,
    job_country,
    merge_surveys,
    page_survey,
)

ROOT = Path(__file__).resolve().parent
CAPTURES = ROOT.parent / "apply" / "captures"
BROWSER_PROFILE = Path.home() / ".kairo" / "browser-profile"
DEFAULT_MAX_PER_DAY = 5
_SELECT = "id,opportunity_id,status,apply_status,dossier,dossier_hash,captures,submitted_at"


def _dossier_urls(job: dict) -> list[str]:
    return list(job.get("apply_urls") or [])


def _dossier_file(field: dict) -> str | None:
    value = field.get("value")
    return str(value) if value else None


@dataclass(slots=True)
class RunEnv:
    """OÙ tourne un essai. Les valeurs par défaut sont celles du Mac de Ben (exécuteur
    local) ; l'exécuteur du cloud (apply_worker.py) fournit les siennes.

    - `browser_profile` None : navigateur neuf pour ce dossier, jeté ensuite ;
    - `interactive` False : aucune fenêtre n'est rendue à l'utilisateur, on n'attend jamais ;
    - `urls` : adresses du formulaire (le cloud les recalcule, il ne croit pas le dossier) ;
    - `guard` : pose ses règles de navigation sur le contexte du navigateur ;
    - `file_for` : fichier local à déposer pour un champ « fichier » (None : aucun) ;
    - `publish` : range une capture et rend la référence à garder en base ;
    - `show_values` False : aucune valeur saisie dans le journal (journaux hébergés) ;
    - `browser_env` : environnement du processus du navigateur ;
    - `proxy` : relais de sortie du navigateur (apply/egress.py) ;
    - `on_report` : reçoit le rapport d'essai en mémoire (le dossier en base est modifiable
      par son utilisateur : on ne l'y relit pas pour décider)."""

    captures_dir: Path = CAPTURES
    browser_profile: Path | None = BROWSER_PROFILE
    interactive: bool = True
    urls: Callable[[dict], list[str]] = _dossier_urls
    guard: Callable[[object], None] | None = None
    file_for: Callable[[dict], str | None] = _dossier_file
    publish: Callable[[Path], str] = str
    show_values: bool = True
    # Environnement du processus du navigateur (None : celui de l'exécuteur). Le cloud
    # n'y laisse aucun secret : une page hostile ne doit rien trouver à lire.
    browser_env: dict[str, str] | None = None
    # Relais par lequel passe TOUT le trafic du navigateur (None : accès direct).
    proxy: str | None = None
    # Reçoit le rapport d'essai tel que l'exécuteur vient de l'établir (None : personne).
    on_report: Callable[[dict], None] | None = None
    stale_profile: str = (
        "Ton profil local a changé depuis la préparation du dossier : "
        "il doit être re-préparé (apply_plan.py --refresh)."
    )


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
def sensitive_value(field: dict, profile: dict, country: str | None = None) -> str | None:
    """Réponse à saisir pour un champ sensible ; None = rien à saisir, champ signalé.

    Question FERMÉE (Oui / Non, liste) : celle du dossier, c'est-à-dire ce que Ben lit
    et valide dans la fiche — sa réponse donnée dans l'app, sinon le défaut pré-rempli
    depuis apply/profile.yaml à la préparation — et seulement si c'est une option du
    formulaire. Question OUVERTE : le profil local, lu maintenant (jamais en base)."""
    if is_closed_sensitive(field):
        value = field.get("value")
        # Choix multiple : la personne peut y avoir donné plusieurs options (copilote). Cet
        # exécuteur n'en saisit qu'UNE : s'il y en a plusieurs, aucune — le champ est signalé.
        if isinstance(value, list) and len(value) == 1:
            value = value[0]
        return value if isinstance(value, str) and value in field["options"] else None
    return prof.sensitive_answer(field["label"], profile, country)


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
    "recruiting_timelines_details": ("recruiting_timelines_details", "timeline-details"),
    "visitor_visa": ("visitor_visa",),
    "hear_about": ("source", "how_did_you_hear"),
    "school": ("college", "school", "university"),
    "major": ("major", "field_of_study"),
    "secondary_major": ("secondary_major",),
    "grad_year": ("ft_employment_start_year", "graduation_year", "grad_year", "degree_end_year"),
    "degree_start": ("degree_start_year", "undergrad_start_year", "start_year"),
    "high_school_year": ("high_school_grad_year",),
    "pronouns": ("pronouns",),
    "city": ("candidate-location",),
}


_DIAL_RX = re.compile(r"\(?\+(\d+)\)?\s*$")


def national_number(number: str, dial: str) -> str:
    """« +33 7 69 95 30 33 » sans son indicatif « 33 » → « 7 69 95 30 33 » (séparateurs
    du profil gardés)."""
    rest, left = number.lstrip()[1:], dial
    while left and rest:
        if rest[0].isdigit():
            if rest[0] != left[0]:
                break
            left = left[1:]
        rest = rest[1:]
    return rest.lstrip(" -.()/")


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
FIELD_REQUIRED_EMPTY = "required_empty"
MAX_FORM_OPTIONS = 4000

# Relevé d'un champ de la page (après remplissage) : nom, nature, requis RÉEL, visible,
# options, valeur affichée, libellé. Requis = attribut `required` / `aria-required`, liste
# marquée `required`, ou astérisque du libellé de son bloc ; l'astérisque d'un libellé de
# groupe (« Approximately when… * » au-dessus de Month / Year) vaut pour ses parties quand
# elles n'en portent pas elles-mêmes. Un <label for> renvoie à son champ (comme Playwright).
_DESCRIBE_FN = """
function describe(el) {
  if (el.tagName === 'LABEL' && el.control) el = el.control;
  const BLOCKS = '.form-dropdown, .form-field, .field, .input-wrapper, fieldset';
  const MARK = '.req, .required, .asterisk';
  const form = el.form || el.closest('form') || document;
  const tag = el.tagName.toLowerCase(), type = (el.type || '').toLowerCase();
  const shown = (n) => !!n && n.getClientRects().length > 0
    && getComputedStyle(n).visibility !== 'hidden';
  const labelFor = (n) => n.id ? document.querySelector(`label[for="${CSS.escape(n.id)}"]`) : null;
  const text = (n) => n ? n.innerText.replace(/\\s+/g, ' ').replace(/\\s*\\*\\s*$/, '').trim() : '';
  const dropdown = type === 'hidden' && el.classList.contains('dropdown-selection')
    ? el.closest('.standard-dropdown') : null;
  const chosen = tag === 'select' && el.id ? document.getElementById(el.id + '_chosen') : null;
  const combo = el.getAttribute('role') === 'combobox' ? el.closest('.select__control') : null;
  // Dépôt de fichier de Greenhouse : une fois le fichier déposé, le champ disparaît et le
  // groupe (role=group, aria-required) affiche le nom du fichier.
  const upload = el.closest('.file-upload');
  const group = type === 'radio' && el.name
    ? [...form.querySelectorAll('input[type=radio]')].filter(r => r.name === el.name) : [el];
  const optionLabel = (l) => {
    const t = l.htmlFor && document.getElementById(l.htmlFor);
    return !!t && ['radio', 'checkbox'].includes((t.type || '').toLowerCase());
  };
  const own = (b) => b ? [...b.querySelectorAll('.form-field-label, legend, label')]
    .filter(l => l.closest(BLOCKS) === b && shown(l) && !optionLabel(l))[0] || null : null;
  const marked = (l) => !!l && (!!l.querySelector(MARK) || /\\*\\s*$/.test(l.innerText.trim()));
  const lf = type !== 'radio' ? labelFor(el) : null;
  const b1 = el.closest(BLOCKS), l1 = lf && shown(lf) ? lf : own(b1);
  const b2 = b1 && b1.parentElement ? b1.parentElement.closest(BLOCKS) : null, l2 = own(b2);
  const parts = b2 ? [...b2.querySelectorAll(BLOCKS)]
    .filter(n => n.parentElement.closest(BLOCKS) === b2) : [];
  const inherit = marked(l2) && !marked(l1) && parts.every(p => !marked(own(p)));
  const required = !el.disabled && (group.some(r => r.required)
    || !!(upload && upload.getAttribute('aria-required') === 'true')
    || el.getAttribute('aria-required') === 'true'
    || !!(dropdown && dropdown.classList.contains('required'))
    || (tag === 'select' && el.classList.contains('required')) || marked(l1) || inherit);
  const visible = !el.disabled && (shown(dropdown || chosen || combo || upload || el)
    || group.some(r => shown(r) || shown(labelFor(r))));
  let kind = 'text', options = [], value = '';
  if (upload) {
    kind = 'file';
    value = text(upload.querySelector('.file-upload__filename'))
      || (el.files && el.files.length ? el.files[0].name : '');
  } else if (combo) {
    // react-select : la valeur est AFFICHÉE (pastilles ou valeur unique), jamais dans
    // input.value ; les options n'existent qu'à l'ouverture de la liste (non relevées).
    const many = !!combo.querySelector('.select__value-container--is-multi');
    const chips = [...combo.querySelectorAll('.select__multi-value__label')].map(text);
    kind = many ? 'multi' : 'list';
    value = many ? chips : text(combo.querySelector('.select__single-value'));
  } else if (dropdown) {
    kind = 'list';
    options = [...new Set([...dropdown.querySelectorAll('li[data-dropdown-selection]')]
      .map(l => l.getAttribute('data-dropdown-selection')).filter(Boolean))];
    value = el.value || '';
  } else if (tag === 'select') {
    kind = el.multiple ? 'multi' : 'list';
    options = [...el.options].filter(o => o.value !== '').map(o => o.text.trim());
    const picked = [...el.selectedOptions].filter(o => o.value !== '').map(o => o.text.trim());
    value = el.multiple ? picked : (picked[0] || '');
  } else if (type === 'radio') {
    kind = 'list';
    options = group.map(r => text(labelFor(r)) || r.value);
    const on = group.find(r => r.checked);
    value = on ? (text(labelFor(on)) || on.value) : '';
  } else if (type === 'checkbox') {
    kind = 'checkbox'; value = el.checked ? 'true' : '';
  } else if (type === 'file') {
    kind = 'file'; value = el.files && el.files.length ? el.files[0].name : '';
  } else {
    kind = tag === 'textarea' ? 'textarea' : 'text'; value = el.value || '';
  }
  const label = inherit ? [text(l2), text(l1)].filter(Boolean).join(' — ') : (text(l1) || text(l2));
  const named = el.name || el.id
    || (upload ? (upload.getAttribute('aria-labelledby') || '').replace(/^upload-label-/, '') : '');
  return { name: named || '', kind, required, visible, options, value, label };
}
"""
_DESCRIBE_JS = "(el) => { " + _DESCRIBE_FN + " return describe(el); }"

# Tous les champs du formulaire (une entrée par nom ; boutons radio groupés), hors champs
# techniques masqués : pour trouver les requis de la page qu'aucune question du dossier ne vise.
_CONTROLS_JS = (
    "(form) => { "
    + _DESCRIBE_FN
    + """
  const seen = new Set(), out = [];
  for (const el of form.querySelectorAll('input, select, textarea')) {
    // Le formulaire React de Greenhouse ne nomme pas ses champs : l'id fait foi.
    const key = el.name || el.id, type = (el.type || '').toLowerCase();
    if (!key || seen.has(key)) continue;
    if (['submit', 'button', 'image', 'reset', 'search'].includes(type)) continue;
    if (type === 'hidden' && !el.classList.contains('dropdown-selection')) continue;
    if (el.title === 'hidden' || /recaptcha/i.test(key)) continue;
    seen.add(key); out.push(describe(el));
  }
  return out;
}
"""
)

# Type de question du dossier pour chaque nature de champ relevée sur la page.
_PAGE_TYPES = {
    "list": "multi_value_single_select",
    "multi": "multi_value_multi_select",
    "textarea": "textarea",
    "text": "input_text",
    "file": "input_file",
}


class FormFiller:
    def __init__(
        self,
        page,
        *,
        profile: dict | None = None,
        country: str | None = None,
        log=log,
        env: RunEnv | None = None,
    ) -> None:
        self.page = page
        self.log = log
        self.env = env or RunEnv()
        self.profile = profile or {}
        # Pays du poste (ISO-2) : les réponses « droit au travail » en dépendent.
        self.country = country
        self.filled: dict[str, object] = {}
        self.missing: list[str] = []
        self.problems: list[str] = []
        # Rapport par champ (clé du dossier → statut, valeur essayée, options…).
        self.report: dict[str, dict] = {}
        # Écarts constatés sur la page après remplissage (build_report).
        self.gaps: list[str] = []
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
        if base.startswith("demographic_"):
            # Formulaire React de Greenhouse : l'id du champ est le numéro de la question.
            sels.insert(0, f"[id='{base.split('_', 1)[1]}']")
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
                    # Un conteneur qui porte l'id attendu (case de consentement de
                    # Greenhouse : <div id=…><input type=checkbox>) → le champ qu'il contient.
                    if el.evaluate("e => !/^(INPUT|SELECT|TEXTAREA|LABEL)$/.test(e.tagName)"):
                        inner = el.locator("input, select, textarea")
                        if inner.count() != 1:
                            continue
                        el = inner.first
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

    # -- listes react-select (formulaire React standard de Greenhouse) ---------------
    def _combobox_options(self, loc) -> list[str]:
        """Options de la liste OUVERTE (elles n'existent dans la page qu'à ce moment-là)."""
        box = self.page.locator(f"[id='react-select-{loc.get_attribute('id')}-listbox']")
        return [o.strip() for o in box.locator("[role='option']").all_inner_texts()]

    def _combobox_shown(self, loc) -> list[str]:
        """Ce que la liste affiche comme choisi : la valeur, ou les pastilles d'une liste
        multiple — jamais `input.value`, qui ne sert qu'à filtrer."""
        return loc.evaluate(
            """el => { const c = el.closest('.select__control');
                       const many = [...c.querySelectorAll('.select__multi-value__label')];
                       const one = c.querySelector('.select__single-value');
                       return many.length ? many.map(x => x.innerText.trim())
                                          : (one ? [one.innerText.trim()] : []); }"""
        )

    def _combobox_open(self, loc) -> list[str]:
        loc.click()
        options: list[str] = []
        for _ in range(4):
            self.page.wait_for_timeout(200)
            options = self._combobox_options(loc)
            if options:
                break
        return options

    def _combobox_close(self, loc) -> None:
        with contextlib.suppress(Exception):
            self.page.keyboard.press("Escape")
            loc.evaluate("el => el.blur()")

    def _combobox_click(self, loc, target: str) -> None:
        """Clique L'option dont le texte est exactement `target` (liste déjà ouverte)."""
        box = self.page.locator(f"[id='react-select-{loc.get_attribute('id')}-listbox']")
        box.locator("[role='option']").nth(self._combobox_options(loc).index(target)).click()
        self.page.wait_for_timeout(200)

    def _suggestion(self, options: list[str], value: str) -> str | None:
        """Suggestion d'une recherche de ville : celle dont le premier segment est la ville
        (« Lausanne, Vaud, Switzerland », pas « Le Mont-sur-Lausanne… »), dans le pays du
        profil s'il y en a plusieurs. Plusieurs candidates : aucune, jamais devinée."""
        city = prof.normalize(value)
        hits = [o for o in options if prof.normalize(o.split(",")[0]) == city]
        if len(hits) > 1:
            country, _ = prof.get(self.profile, "identity.country")
            names = prof.COUNTRY_NAMES.get(prof.country_code(str(country or "")) or "", ())
            wanted = {prof.normalize(n) for n in names}
            hits = [o for o in hits if prof.normalize(o.split(",")[-1]) in wanted]
        return hits[0] if len(hits) == 1 else None

    def _combobox_pick(self, loc, value, role: str = "") -> str:
        """Choisit dans une liste react-select l'option qui CORRESPOND à la valeur (égalité
        normalisée, alias du profil) et la clique : taper puis Entrée prendrait la première
        option qui contient le texte (« Kansas » → « Arkansas »). Liste à recherche distante
        (ville) : la valeur est tapée, puis la suggestion est choisie. Aucune → NoOption."""
        text = str(value).strip()
        wanted = prof.variants(text, prof.aliases_for(role, self.profile))
        options = self._combobox_open(loc)
        if options:
            target = prof.best_option(options, wanted)
        else:
            loc.press_sequentially(text, delay=30)
            for _ in range(32):  # suggestions du réseau : jusqu'à 8 s
                self.page.wait_for_timeout(250)
                options = self._combobox_options(loc)
                if options:
                    break
            target = prof.best_option(options, wanted) or self._suggestion(options, text)
        if target is None:
            self._combobox_close(loc)
            raise NoOption(text, options[:MAX_FORM_OPTIONS])
        self._combobox_click(loc, target)
        if target not in self._combobox_shown(loc):
            raise RuntimeError(f"liste : l'option {target!r} n'a pas été retenue")
        return target

    def _phone_country(self):
        """Sélecteur d'indicatif séparé du numéro : liste « maison » de Jane Street
        (« France (+33) ») ou liste « Country » du formulaire React de Greenhouse
        (« France +33 ») ; None sur un formulaire à un seul champ téléphone."""
        for sel in (
            "input.dropdown-selection[name*='country_code']",
            ".phone-input__country input[role='combobox']",
        ):
            loc = self.page.locator(sel)
            if loc.count():
                return loc.first
        return None

    def _fill_phone(self, loc, number: str, country) -> None:
        """Numéro international du profil (« +33 7 69 95 30 33 ») sur un formulaire à
        indicatif séparé : le pays de l'indicatif dans la liste, le numéro NATIONAL dans le
        champ (sinon la page montre « +1 | +33 7… »). Un indicatif partagé par plusieurs pays
        (+1, +44…) n'est jamais deviné : à choisir sur la page."""
        if not number.startswith("+"):
            loc.fill(number)
            return
        combobox = (country.get_attribute("role") or "") == "combobox"
        if combobox:
            options = self._combobox_open(country)
        else:
            options = (
                country.locator("xpath=../..")
                .locator("li[data-dropdown-selection]")
                .evaluate_all("ls => ls.map(l => l.getAttribute('data-dropdown-selection') || '')")
            )
        dial_of = {o: m.group(1) for o in options if (m := _DIAL_RX.search(o))}
        digits = re.sub(r"\D", "", number)
        dial = max((d for d in set(dial_of.values()) if digits.startswith(d)), key=len, default="")
        countries = [o for o, d in dial_of.items() if d == dial]
        if len(countries) != 1:
            if combobox:
                self._combobox_close(country)
            raise RuntimeError(
                f"indicatif +{dial} partagé par plusieurs pays : à choisir"
                if countries
                else f"indicatif de {number!r} absent de la liste du formulaire"
            )
        if combobox:
            self._combobox_click(country, countries[0])
        else:
            self._dropdown_custom(country, countries[0])
        loc.fill(national_number(number, dial))

    def phone_on_page(self) -> str | None:
        """Téléphone tel que la page le montre : indicatif choisi + numéro (None : pas
        d'indicatif séparé)."""
        country = self._phone_country()
        if country is None:
            return None
        if (country.get_attribute("role") or "") == "combobox":
            shown = " ".join(self._combobox_shown(country))
        else:
            shown = country.input_value() or ""
        m = _DIAL_RX.search(shown)
        number = self.page.locator("input[type='tel']").first.input_value().strip()
        return " ".join(p for p in (f"+{m.group(1)}" if m else "", number) if p)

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
                # Le fichier vient de l'environnement, pas d'un chemin lu dans le dossier
                # (dans le cloud, le dossier est une donnée de l'utilisateur).
                path = self.env.file_for(field)
                if not path:
                    self.missing.append(f"{field['label']} (document absent)")
                    self.note(field, FIELD_NOT_FOUND)
                    self.log(f"    ? document absent : {field['label']}")
                    return
                loc.set_input_files(path)
            elif field.get("role") == "phone" and (country := self._phone_country()) is not None:
                self._fill_phone(loc, str(value).strip(), country)
            elif (loc.get_attribute("role") or "") == "combobox":
                picked = [self._combobox_pick(loc, v, field.get("role") or "") for v in values]
                chosen = picked[0] if len(picked) == 1 else None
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
            hide = field.get("kind") == "sensitive" or not self.env.show_values
            shown = "•••" if hide else str(chosen or value)[:50]
            self.log(f"    ✓ {field['label'][:50]} ← {shown}")
        except NoOption as e:
            hide = field.get("kind") == "sensitive" or not self.env.show_values
            why = "aucune option ne correspond" if hide else str(e)
            self.problems.append(f"{field['label']} : {why}")
            self.note(field, FIELD_NO_OPTION, value, options=e.options)
            self.log(f"    ✗ {field['label']} : {why} ({len(e.options)} options relevées)")
        except Exception as e:  # noqa: BLE001
            # Le message d'un navigateur peut citer la valeur saisie : pas dans un journal hébergé.
            why = problem_text(field, e) if self.env.show_values else "le remplissage a échoué"
            self.problems.append(f"{field['label']} : {why}")
            self.note(field, FIELD_ERROR, value)
            self.log(f"    ✗ {field['label']} : {why}")
        finally:
            self._close_dropdowns()

    def survey(self, fields: list[dict]) -> dict:
        """Relevé de la page APRÈS remplissage, par question du dossier (``fields`` : clé →
        relevé, None = introuvable) et pour les requis qu'aucune question ne vise
        (``extra``). Les valeurs relevées servent au contrôle ; elles ne sont jamais
        écrites telles quelles (``page_survey`` n'en garde que la structure)."""
        out: dict[str, dict | None] = {}
        covered: set[str] = set()
        auto: set[str] = set()  # remplis par l'exécuteur à partir d'une autre réponse
        for f in fields:
            if f.get("kind") == "hidden":
                continue
            loc = self._locate(f)
            try:
                desc = loc.evaluate(_DESCRIBE_JS) if loc is not None else None
            except Exception:  # noqa: BLE001 — élément détaché : traité comme introuvable
                desc = None
            if desc and f.get("role") == "phone" and (shown := self.phone_on_page()) is not None:
                desc["value"] = shown
                country = self._phone_country()
                auto.add(country.get_attribute("name") or country.get_attribute("id") or "")
            if desc and f.get("role") == "email":
                auto.add("email_confirmation")  # saisie par l'exécuteur, même valeur
            out[f["key"]] = desc
            if desc and desc["name"]:
                covered.add(desc["name"])
        form = self.page.locator("form:has(#first_name), form").first
        try:
            controls = form.evaluate(_CONTROLS_JS) if form.count() else []
        except Exception:  # noqa: BLE001
            controls = []
        extra, derived = [], []
        for c in controls:
            if not (c["required"] and c["visible"]):
                continue
            if c["name"] in auto:
                # Confirmation d'email, indicatif : contrôlé, jamais ajouté au dossier.
                derived.append(c)
            elif c["name"] not in covered:
                # Une case requise (consentement) devient une attestation : à Ben de la cocher.
                extra.append({**c, "key": f"page:{c['name']}"})
        return {"fields": out, "extra": extra, "derived": derived}


def captcha_present(page) -> bool:
    """reCAPTCHA sur la page, visible ou invisible (Enterprise : cadre + champ de réponse)."""
    return (
        page.locator("iframe[src*='recaptcha']").count() > 0
        and page.locator(
            ".g-recaptcha, #recaptcha, .grecaptcha-badge, [name='g-recaptcha-response']"
        ).count()
        > 0
    )


def owned(app_row: dict | None) -> dict:
    """Colonne `user_id` d'une ligne écrite POUR une candidature (docs/TENANCY.md : toute
    écriture du service porte le compte de la candidature — sans session, la base ne peut
    pas le deviner). Vide tant que la candidature lue n'en porte pas."""
    user_id = (app_row or {}).get("user_id")
    return {"user_id": user_id} if user_id else {}


def record_step(
    client,
    application_id: str,
    step: str,
    *,
    source: str = "runner",
    note: str | None = None,
    user_id: str | None = None,
) -> None:
    """Étape de timeline (migration 022) + colonnes dérivées ; jamais bloquant si la table
    manque."""
    try:
        client.table("application_event").insert(
            {
                "application_id": application_id,
                "step": step,
                "source": source,
                "note": note,
                **owned({"user_id": user_id}),
            }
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


def _blank(value) -> bool:
    return value is None or value == "" or value == []


def _same(shown, wanted, *, phone: bool = False) -> bool:
    """La page montre-t-elle la valeur voulue ? (casse, accents, ponctuation ignorés ; un
    téléphone se compare chiffre à chiffre, indicatif compris)."""
    if phone:
        return re.sub(r"\D", "", str(shown)) == re.sub(r"\D", "", str(wanted))

    def norm(v) -> set[str]:
        return {prof.normalize(str(x)) for x in (v if isinstance(v, list) else [v]) if str(x)}

    return norm(shown) == norm(wanted)


def expected_on_page(f: dict, profile: dict, country: str | None = None):
    """Ce que la page doit montrer pour ce champ du dossier (None : rien à comparer)."""
    if f.get("kind") in ("hidden", "attestation", "file") or f.get("type") == "input_file":
        return None
    if f.get("kind") == "sensitive":
        return sensitive_value(f, profile, country) or ""
    return "" if f.get("value") is None else f.get("value")


def build_report(fields: list[dict], filler: FormFiller, survey: dict, *, captcha: bool) -> dict:
    """Rapport d'essai par champ, écrit dans le dossier (`dossier.runner`) pour l'app.

    Il juge la PAGE telle qu'elle est après remplissage, pas ce que l'exécuteur croit avoir
    fait : un champ requis (sur la page) resté vide, ou une valeur affichée autre que celle
    du dossier, est un ÉCART (``gaps``) — y compris pour un requis qu'aucune question du
    dossier ne vise. Un champ sensible n'y laisse que son statut (FormFiller.note)."""
    for f in fields:
        key, desc = f["key"], survey["fields"].get(f["key"])
        status = (filler.report.get(key) or {}).get("status")
        if f.get("kind") == "hidden" or desc is None or status == FIELD_SAME_TARGET:
            continue
        if desc["required"] and desc["visible"] and _blank(desc["value"]):
            filler.gaps.append(key)
            if status in (None, FIELD_FILLED):
                filler.note(f, FIELD_REQUIRED_EMPTY, f.get("value"))
            continue
        wanted = expected_on_page(f, filler.profile, filler.country)
        if wanted is None or not desc["visible"] or (_blank(wanted) and _blank(desc["value"])):
            continue
        chosen = (filler.report.get(key) or {}).get("chosen")
        if _same(desc["value"], wanted, phone=f.get("role") == "phone") or (
            chosen and _same(desc["value"], chosen)
        ):
            continue
        filler.gaps.append(key)
        filler.note(f, FIELD_MISMATCH, f.get("value"))
    for c in survey["extra"]:
        # Requis de la page qu'aucune question du dossier ne vise : vide, ou rempli par la
        # page elle-même (valeur que Ben n'a pas validée).
        filler.gaps.append(c["key"])
        status = FIELD_REQUIRED_EMPTY if _blank(c["value"]) else FIELD_MISMATCH
        filler.report[c["key"]] = {"status": status, "value": ""}
    for c in survey["derived"]:
        if _blank(c["value"]):
            filler.gaps.append(f"page:{c['name']}")
    ok = (FIELD_FILLED, FIELD_SAME_TARGET)
    problems = {k for k, v in filler.report.items() if v["status"] not in ok} | set(filler.gaps)
    return {
        "at": datetime.now(UTC).isoformat(timespec="seconds"),
        "ok": not problems,
        "captcha": captcha,
        "problems": len(problems),
        "gaps": list(dict.fromkeys(filler.gaps)),
        "fields": dict(filler.report),
    }


def check_form(page, fields: list[dict], filler: FormFiller, *, captcha: bool) -> tuple[dict, dict]:
    """Contrôle APRÈS remplissage : (rapport d'essai, relevé de la page)."""
    survey = filler.survey(fields)
    return build_report(fields, filler, survey, captcha=captcha), survey


def _shape(fields: list[dict]) -> list:
    return [
        (
            f.get("key"),
            f.get("value"),
            bool(f.get("edited")),
            bool(f.get("required")),
            f.get("type"),
        )
        for f in fields
    ]


def save_report(
    client,
    app_row: dict,
    report: dict,
    *,
    page: dict | None = None,
    profile: dict | None = None,
    log=log,
    **columns,
) -> None:
    """Rapport dans le dossier, et dossier CORRIGÉ par le relevé de la page (`page`).

    Le dossier est RELU juste avant l'écriture : une réponse que Ben corrige dans l'app
    pendant l'essai n'est pas écrasée par la copie lue au départ. Si le relevé change le
    dossier (requis, type, options, question ajoutée ou retirée), l'écriture suit la règle
    des re-préparations (apply_plan.replan_payload) : copie d'avant dans `dossier_previous`,
    validation à refaire si quelque chose a bougé, étape inscrite au parcours. Les réponses
    de Ben ne sont jamais remplacées ; celles dont la question a disparu vont dans
    `dossier.unplaced`."""
    from apply_plan import note_revalidation, replan_payload, save_replan

    fresh = (
        client.table("application")
        .select(
            "*" if app_row.get("user_id") else "id,apply_status,dossier,dossier_hash,approved_at"
        )
        .eq("id", app_row["id"])
        .limit(1)
        .execute()
    ).data
    row = (fresh[0] if fresh else None) or app_row
    current = row.get("dossier") or app_row.get("dossier") or {}
    dossier = dict(current)
    if page is not None:
        page = merge_surveys(current.get("page"), page)
        fields, lost = apply_survey(current.get("fields") or [], page, profile or {})
        unplaced = list(current.get("unplaced") or [])
        known = {u.get("key") for u in unplaced}
        unplaced += [u for u in lost if u.get("key") not in known]
        dossier.update(fields=fields, page=page)
        if unplaced:
            dossier["unplaced"] = unplaced
        dossier["empty"] = [
            f["key"]
            for f in fields
            if f["kind"] == "unknown" or (f["kind"] == "free_text" and not f["value"])
        ]
    keys = {f["key"] for f in dossier.get("fields") or []}
    fields_report = report.get("fields") or {}
    dossier["runner"] = {**report, "fields": {k: v for k, v in fields_report.items() if k in keys}}
    if _shape(dossier.get("fields") or []) == _shape(current.get("fields") or []):
        client.table("application").update({"dossier": dossier, **columns}).eq(
            "id", app_row["id"]
        ).execute()
        return
    dossier["hash"] = dossier_hash(dossier)
    was_approved = row.get("apply_status") == "approved"
    payload = replan_payload(dossier, row)
    if payload["apply_status"] != "approved":
        columns.pop("apply_status", None)  # à revalider : ce n'est plus « à finir à la main »
    save_replan(client, app_row["id"], {**payload, **columns}, log)
    log(f"  dossier corrigé d'après la page : {payload['apply_status']} (copie d'avant gardée)")
    if was_approved and payload["apply_status"] != "approved":
        note_revalidation(
            client,
            app_row["id"],
            payload["apply_status"],
            log,
            note="Essai à blanc : la page pose d'autres questions que le dossier, à relire.",
            user_id=row.get("user_id") or app_row.get("user_id"),
        )


def fill_form(
    page,
    fields: list[dict],
    profile: dict,
    *,
    country: str | None = None,
    log=log,
    env: RunEnv | None = None,
) -> FormFiller:
    """Remplit le formulaire ouvert avec les champs du dossier — rien n'est envoyé."""
    filler = FormFiller(page, profile=profile, country=country, log=log, env=env)
    for f in fields:
        kind, value = f.get("kind"), f.get("value")
        if kind in ("hidden",):
            continue
        if kind == "sensitive":
            value = sensitive_value(f, profile, country)
            if not value and f.get("flag") == "optionnel" and not f.get("required"):
                continue  # question ouverte sans objet (aucun sponsoring demandé dans ce pays)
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
                    loc.check(force=True)  # case stylée : l'<input> peut être masqué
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
    return filler


def _hand_over(env: RunEnv, what: str) -> None:
    """« À toi de finir ». Sur le Mac, la fenêtre reste ouverte jusqu'à Ctrl-C ; ailleurs il
    n'y a pas de fenêtre à rendre : on s'arrête, la capture et le message font le relais."""
    if not env.interactive:
        log(what)
        return
    log(f"{what} — fenêtre laissée ouverte (Ctrl-C pour fermer)")
    try:
        while True:
            time.sleep(60)
    except KeyboardInterrupt:
        pass


def run_one(
    client,
    app_row: dict,
    *,
    profile: dict,
    send: bool,
    keep_open: int,
    headless: bool,
    validated: bool = True,
    env: RunEnv | None = None,
) -> str:
    """Un dossier : remplit la page, la relève, écrit le rapport et le dossier corrigé.
    `validated=False` (essai à blanc d'un dossier pas encore validé, --unvalidated) : pas
    de contrôle d'empreinte (rien n'a été validé), statut jamais modifié par l'essai.
    `env` : où tourne l'essai (défaut : le Mac de Ben)."""
    from playwright.sync_api import sync_playwright

    env = env or RunEnv()

    dossier = app_row["dossier"] or {}
    job = dossier.get("job") or {}
    # Rôles recalculés (un dossier préparé avant une correction des rôles garde l'ancien).
    fields = [dict(f, role=field_role(f)) for f in dossier.get("fields") or []]
    if validated and dossier_hash(dossier) != app_row.get("dossier_hash"):
        client.table("application").update(
            {
                "apply_status": "needs_human",
                "apply_error": "Le dossier a changé depuis ta validation : relis-le et valide-le.",
            }
        ).eq("id", app_row["id"]).execute()
        log("  ✗ hash différent de celui validé : rien n'est fait")
        return "needs_human"
    if dossier.get("profile_fingerprint") != prof.fingerprint(profile):
        client.table("application").update({"apply_error": env.stale_profile}).eq(
            "id", app_row["id"]
        ).execute()
        log("  ✗ dossier préparé avec un ancien profil : à re-préparer d'abord")
        return "stale"
    env.captures_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    prefix = env.captures_dir / f"{app_row['id'][:8]}-{stamp}"
    captures: list[str] = list(app_row.get("captures") or [])
    status = app_row.get("apply_status") or "approved"
    if send:
        client.table("application").update({"apply_status": "submitting"}).eq(
            "id", app_row["id"]
        ).execute()

    with sync_playwright() as p:
        viewport = {"width": 1280, "height": 1600}
        if env.browser_profile is not None:
            env.browser_profile.mkdir(parents=True, exist_ok=True)
            ctx = p.chromium.launch_persistent_context(
                str(env.browser_profile), headless=headless, viewport=viewport
            )
        else:
            # Navigateur neuf pour ce dossier : rien ne passe d'un utilisateur à l'autre.
            via = {"server": env.proxy, "bypass": "<-loopback>"} if env.proxy else None
            # WebRTC ouvrirait de l'UDP direct, hors du relais : interdit quand il y en a un.
            udp = "disable_non_proxied_udp"
            flags = [
                f"--force-webrtc-ip-handling-policy={udp}",
                f"--webrtc-ip-handling-policy={udp}",
            ]
            ctx = p.chromium.launch(
                headless=headless, env=env.browser_env, proxy=via, args=flags if env.proxy else []
            ).new_context(viewport=viewport, accept_downloads=False)
        if env.guard is not None:
            env.guard(ctx)
        page = ctx.new_page()
        opened = None
        for url in env.urls(job):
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
            if keep_open and env.interactive:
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

        filler = fill_form(page, fields, profile, country=job_country(job), env=env)

        page.wait_for_timeout(1000)
        before = str(prefix.with_name(prefix.name + "-before.png"))
        page.screenshot(path=before, full_page=True)
        captures.append(env.publish(Path(before)))
        log(f"  capture avant envoi : {before}")

        # Contrôle : la PAGE telle qu'elle est = ce que Ben a validé (requis réels compris).
        report, survey = check_form(page, fields, filler, captcha=captcha_present(page))
        report["capture"] = Path(before).name
        report["mode"] = "send" if send else "dry-run"
        if env.on_report is not None:
            env.on_report(report)
        page_data = page_survey(survey, gh_id=str(job.get("gh_id") or ""), url=page.url)
        gaps = report["gaps"]
        empties = [k for k in gaps if report["fields"].get(k, {}).get("status") != FIELD_MISMATCH]
        labels = {f["key"]: f["label"] for f in fields} | {
            c["key"]: c["label"] or c["name"] for c in survey["extra"]
        }
        for key in gaps:
            why = report["fields"].get(key, {}).get("status") or FIELD_REQUIRED_EMPTY
            text = {
                FIELD_MISMATCH: "affiché autrement que dans le dossier",
                FIELD_NO_OPTION: "requis, vide : pas dans la liste",
            }.get(why, "requis sur la page, vide")
            log(f"    ≠ {labels.get(key, key)[:60]} : {text}")
        log(
            f"  rempli : {len(filler.filled)} · introuvables : {len(filler.missing)} · "
            f"écarts : {len(gaps)} (dont requis vides : {len(empties)}) · "
            f"captcha : {report['captcha']}"
        )
        # Journal technique complet (exceptions comprises) : local, jamais à l'écran.
        report_path = prefix.with_name(prefix.name + "-report.json")
        report_path.write_text(
            json.dumps(
                report
                | {"problems_detail": filler.problems, "missing": filler.missing, "url": opened},
                ensure_ascii=False,
                indent=1,
            ),
            encoding="utf-8",
        )

        blocked = bool(gaps or filler.problems or filler.missing or report["captcha"])
        if not send:
            status = app_row.get("apply_status") or "approved"
            save_report(
                client,
                app_row,
                report,
                page=page_data,
                profile=profile,
                captures=captures,
                apply_error=None,
            )
            log(
                "  DRY-RUN : rien n'est envoyé."
                + (f" Fenêtre ouverte {keep_open} s." if keep_open else "")
            )
            if keep_open and env.interactive:
                time.sleep(keep_open)
            ctx.close()
            return status
        if blocked:
            save_report(
                client,
                app_row,
                report,
                page=page_data,
                profile=profile,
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
            _hand_over(env, "  ✗ needs_human")
            ctx.close()
            return "needs_human"
        # Envoi réel.
        submit = page.locator("#submit_app, button[type=submit], input[type=submit]").first
        submit.click()
        page.wait_for_timeout(4000)
        after = str(prefix.with_name(prefix.name + "-after.png"))
        page.screenshot(path=after, full_page=True)
        captures.append(env.publish(Path(after)))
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
            _hand_over(env, "  ✗ confirmation absente")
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
                **owned(app_row),
            }
        ).execute()
        record_step(
            client,
            app_row["id"],
            "sent",
            source="runner",
            note=f"Envoyée par l'exécuteur ({job.get('company')})",
            user_id=app_row.get("user_id"),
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
    ap.add_argument(
        "--unvalidated",
        action="store_true",
        help="dry-run d'un dossier PAS ENCORE validé (--application requis) : rien n'est "
        "envoyé, son statut ne change pas",
    )
    args = ap.parse_args()
    if args.send and args.headless:
        ap.error("--send exige une fenêtre visible")
    if args.unvalidated and (args.send or not args.application):
        ap.error("--unvalidated : dry-run seulement, avec --application <uuid>")

    profile = prof.load_profile()
    client = db.get_client()
    # Les dossiers DU COMPTE du client seulement : ce script remplit des formulaires avec le
    # profil local de Ben — jamais la candidature d'un autre compte (service_role voit tout).
    me = personal.user_of(client)
    q = client.table("application").select(_SELECT).eq("user_id", me)
    if args.unvalidated:
        q = q.in_("apply_status", ["drafted", "ready", "approved", "needs_human", "failed"])
    else:
        q = q.eq("apply_status", "approved")
    if args.application:
        q = q.eq("id", args.application)
    rows = q.execute().data
    if not rows:
        print(
            "Aucun dossier à essayer — valide-le d'abord dans l'app"
            + ("." if args.unvalidated else " (ou --unvalidated --application <uuid>).")
        )
        return
    sent_today = 0
    if args.send:
        today = date.today().isoformat()
        sent_today = len(
            client.table("application")
            .select("id")
            .eq("user_id", me)
            .eq("apply_status", "submitted")
            .gte("submitted_at", today)
            .execute()
            .data
        )
    mode = "ENVOI RÉEL" if args.send else "DRY-RUN (rien n'est envoyé)"
    print(
        f"▸ {len(rows)} dossier(s) {'à essayer' if args.unvalidated else 'approuvé(s)'} — "
        f"mode {mode} · "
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
            validated=not args.unvalidated,
        )
        if result == "submitted":
            sent_today += 1
    print("Terminé.")


if __name__ == "__main__":
    main()
