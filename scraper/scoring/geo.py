"""Pays d'une annonce, lu dans son libellé de lieu — déterministe, sans réseau.

Les sources écrivent le lieu chacune à sa façon : LinkedIn « Berlin, Berlin, Germany »,
Indeed « Berlin, BE, DE », pages carrières « Remote - USA » ou « London - UK2 ».
`countries_of` rend les pays (ISO-2) nommés par le libellé, dans l'ordre ; un tuple vide
quand rien ne se lit (« Remote », « Hybrid », « Europe ») — jamais un pays deviné.
`city_key` rend la ville sous un nom unique (« Zürich, ZH, CH » et « Zurich, Switzerland »
sont la même), pour rapprocher la même annonce vue par deux sources (`dedupe.py`).

Ordre de lecture d'un lieu : un pays nommé ; sinon le code pays de fin (« ville, région,
PAYS ») ; sinon « ville, XX » ; sinon une ville connue ; sinon un État américain écrit en
toutes lettres.

« ville, XX » est le cas délicat, XX pouvant être un État américain, un pays, une province
ou un canton. La ville tranche quand elle est connue (« Toronto, CA », « Bern, BE »,
« Tel Aviv, IL »). Sinon un code d'État américain se lit comme un État (« Irvine, CA »),
sauf « DE » : l'Allemagne publie bien plus d'offres que le Delaware, dont seules les villes
listées se lisent comme américaines.
"""

from __future__ import annotations

import re
import unicodedata
from functools import lru_cache

# Union européenne + Espace économique européen (libre circulation des travailleurs).
EU_EEA: frozenset[str] = frozenset(
    [
        "AT",
        "BE",
        "BG",
        "HR",
        "CY",
        "CZ",
        "DK",
        "EE",
        "FI",
        "FR",
        "DE",
        "GR",
        "HU",
        "IE",
        "IT",
        "LV",
        "LT",
        "LU",
        "MT",
        "NL",
        "PL",
        "PT",
        "RO",
        "SK",
        "SI",
        "ES",
        "SE",
        "IS",
        "LI",
        "NO",
    ]
)

# Code ISO-2 → noms rencontrés dans les libellés (anglais, français, langue du pays).
_COUNTRIES: dict[str, tuple[str, ...]] = {
    "AE": ("united arab emirates", "uae", "u.a.e.", "emirats arabes unis"),
    "AR": ("argentina", "argentine"),
    "AT": ("austria", "autriche", "osterreich"),
    "AU": ("australia", "australie"),
    "BE": ("belgium", "belgique", "belgie"),
    "BG": ("bulgaria", "bulgarie"),
    "BR": ("brazil", "brasil", "bresil"),
    "CA": ("canada",),
    "CH": ("switzerland", "suisse", "schweiz", "svizzera"),
    "CL": ("chile", "chili"),
    "CN": ("china", "chine", "mainland china", "people's republic of china"),
    "CO": ("colombia", "colombie"),
    "CR": ("costa rica",),
    "CY": ("cyprus", "chypre"),
    "CZ": ("czech republic", "czechia", "republique tcheque", "tchequie"),
    "DE": ("germany", "allemagne", "deutschland"),
    "DK": ("denmark", "danemark", "danmark"),
    "EE": ("estonia", "estonie"),
    "EG": ("egypt", "egypte"),
    "ES": ("spain", "espagne", "espana"),
    "FI": ("finland", "finlande", "suomi"),
    "FR": ("france",),
    "GB": (
        "united kingdom",
        "uk",
        "u.k.",
        "great britain",
        "england",
        "scotland",
        "wales",
        "northern ireland",
        "royaume-uni",
        "royaume uni",
        "angleterre",
    ),
    "GR": ("greece", "grece"),
    "HK": ("hong kong", "hong kong sar", "hongkong"),
    "HR": ("croatia", "croatie"),
    "HU": ("hungary", "hongrie"),
    "ID": ("indonesia", "indonesie"),
    "IE": ("ireland", "irlande", "republic of ireland"),
    "IL": ("israel",),
    "IN": ("india", "inde"),
    "IS": ("iceland", "islande"),
    "IT": ("italy", "italie", "italia"),
    "JP": ("japan", "japon"),
    "KE": ("kenya",),
    "KR": ("south korea", "korea", "republic of korea", "coree du sud", "coree"),
    "LI": ("liechtenstein",),
    "LT": ("lithuania", "lituanie"),
    "LU": ("luxembourg",),
    "LV": ("latvia", "lettonie"),
    "MA": ("morocco", "maroc"),
    "MT": ("malta", "malte"),
    "MX": ("mexico", "mexique"),
    "MY": ("malaysia", "malaisie"),
    "NG": ("nigeria",),
    "NL": ("netherlands", "the netherlands", "pays-bas", "pays bas", "nederland", "holland"),
    "NO": ("norway", "norvege", "norge"),
    "NZ": ("new zealand", "nouvelle-zelande"),
    "PH": ("philippines",),
    "PK": ("pakistan",),
    "PL": ("poland", "pologne", "polska"),
    "PT": ("portugal",),
    "QA": ("qatar",),
    "RO": ("romania", "roumanie"),
    "RS": ("serbia", "serbie"),
    "RU": ("russia", "russie"),
    "SA": ("saudi arabia", "arabie saoudite"),
    "SE": ("sweden", "suede", "sverige"),
    "SG": ("singapore", "singapour"),
    "SI": ("slovenia", "slovenie"),
    "SK": ("slovakia", "slovaquie"),
    "TH": ("thailand", "thailande"),
    "TN": ("tunisia", "tunisie"),
    "TR": ("turkey", "turkiye", "turquie"),
    "TW": ("taiwan",),
    "UA": ("ukraine",),
    "US": (
        "united states",
        "united states of america",
        "usa",
        "u.s.a.",
        "u.s.",
        "us",
        "etats-unis",
        "etats unis",
    ),
    "VN": ("vietnam", "viet nam"),
    "ZA": ("south africa", "afrique du sud"),
}

_US_STATES: dict[str, str] = {
    "AL": "alabama",
    "AK": "alaska",
    "AZ": "arizona",
    "AR": "arkansas",
    "CA": "california",
    "CO": "colorado",
    "CT": "connecticut",
    "DE": "delaware",
    "FL": "florida",
    "GA": "georgia",
    "HI": "hawaii",
    "ID": "idaho",
    "IL": "illinois",
    "IN": "indiana",
    "IA": "iowa",
    "KS": "kansas",
    "KY": "kentucky",
    "LA": "louisiana",
    "ME": "maine",
    "MD": "maryland",
    "MA": "massachusetts",
    "MI": "michigan",
    "MN": "minnesota",
    "MS": "mississippi",
    "MO": "missouri",
    "MT": "montana",
    "NE": "nebraska",
    "NV": "nevada",
    "NH": "new hampshire",
    "NJ": "new jersey",
    "NM": "new mexico",
    "NY": "new york",
    "NC": "north carolina",
    "ND": "north dakota",
    "OH": "ohio",
    "OK": "oklahoma",
    "OR": "oregon",
    "PA": "pennsylvania",
    "RI": "rhode island",
    "SC": "south carolina",
    "SD": "south dakota",
    "TN": "tennessee",
    "TX": "texas",
    "UT": "utah",
    "VT": "vermont",
    "VA": "virginia",
    "WA": "washington",
    "WV": "west virginia",
    "WI": "wisconsin",
    "WY": "wyoming",
    "DC": "district of columbia",
}
# Provinces canadiennes écrites « ville, XX » (un code qui est aussi un pays — « SK », la
# Slovaquie — se lit d'abord comme le pays, sauf ville canadienne connue).
_CA_PROVINCES = frozenset({"ON", "BC", "QC", "AB", "MB", "SK", "NS", "NB"})
# Codes d'État américain qui se lisent d'abord comme un pays, et les villes de l'État qui
# font exception.
_COUNTRY_BEFORE_STATE: dict[str, frozenset[str]] = {
    "DE": frozenset({"wilmington", "dover", "newark", "middletown", "lewes", "georgetown"}),
}

# Villes → pays : les places où les offres se concentrent, sous leurs noms courants.
_CITIES: dict[str, tuple[str, ...]] = {
    "AE": ("dubai", "abu dhabi"),
    "AT": ("vienna", "wien", "vienne", "graz", "linz"),
    "AU": ("sydney", "melbourne", "brisbane", "perth", "canberra"),
    "BE": ("brussels", "bruxelles", "brussel", "antwerp", "anvers", "ghent", "gent", "leuven"),
    "BR": ("sao paulo", "rio de janeiro"),
    "CA": (
        "toronto",
        "vancouver",
        "montreal",
        "ottawa",
        "waterloo",
        "calgary",
        "edmonton",
        "saskatoon",
        "regina",
    ),
    "CH": (
        "zurich",
        "zuerich",
        "geneva",
        "geneve",
        "genf",
        "lausanne",
        "basel",
        "bale",
        "bern",
        "berne",
        "zug",
        "lugano",
        "st. gallen",
        "winterthur",
        "luzern",
        "lucerne",
        "neuchatel",
    ),
    "CN": ("shanghai", "beijing", "shenzhen", "hangzhou", "guangzhou", "chengdu", "nanjing"),
    "CZ": ("prague", "praha", "brno"),
    "DE": (
        "berlin",
        "munich",
        "munchen",
        "muenchen",
        "hamburg",
        "frankfurt",
        "frankfurt am main",
        "cologne",
        "koln",
        "stuttgart",
        "dusseldorf",
        "karlsruhe",
        "dresden",
        "leipzig",
        "aachen",
        "heidelberg",
        "nuremberg",
        "nurnberg",
        "bonn",
        "darmstadt",
        "potsdam",
    ),
    "DK": ("copenhagen", "kobenhavn", "copenhague", "aarhus"),
    "ES": ("madrid", "barcelona", "barcelone", "valencia", "malaga", "sevilla", "bilbao"),
    "FI": ("helsinki", "espoo", "tampere"),
    "FR": (
        "paris",
        "lyon",
        "toulouse",
        "grenoble",
        "nantes",
        "lille",
        "bordeaux",
        "marseille",
        "nice",
        "rennes",
        "strasbourg",
        "montpellier",
        "sophia antipolis",
        "saclay",
        "palaiseau",
        "courbevoie",
        "la defense",
        "puteaux",
        "nanterre",
        "massy",
        "velizy",
        "boulogne-billancourt",
        "issy-les-moulineaux",
        "levallois-perret",
        "guyancourt",
    ),
    "GB": (
        "london",
        "londres",
        "cambridge",
        "oxford",
        "manchester",
        "edinburgh",
        "bristol",
        "glasgow",
        "leeds",
        "birmingham",
        "belfast",
        "cardiff",
    ),
    "GR": ("athens", "athenes"),
    "HU": ("budapest",),
    "IE": ("dublin", "cork", "galway", "limerick"),
    "IL": (
        "tel aviv",
        "tel aviv-yafo",
        "tel-aviv",
        "jerusalem",
        "haifa",
        "herzliya",
        "ramat gan",
        "petah tikva",
        "yokneam",
        "beer sheva",
        "netanya",
        "ra'anana",
    ),
    "IN": (
        "bengaluru",
        "bangalore",
        "hyderabad",
        "mumbai",
        "delhi",
        "new delhi",
        "pune",
        "chennai",
        "gurgaon",
        "gurugram",
        "noida",
        "kolkata",
        "ahmedabad",
    ),
    "IT": ("milan", "milano", "rome", "roma", "turin", "torino", "bologna"),
    "JP": ("tokyo", "osaka", "kyoto", "yokohama"),
    "KR": ("seoul", "pangyo", "seongnam", "busan"),
    "LU": ("luxembourg city",),
    "MX": ("mexico city", "guadalajara"),
    "NL": (
        "amsterdam",
        "rotterdam",
        "eindhoven",
        "utrecht",
        "the hague",
        "den haag",
        "delft",
        "veldhoven",
    ),
    "NO": ("oslo", "trondheim", "bergen"),
    "PL": ("warsaw", "warszawa", "varsovie", "krakow", "cracow", "wroclaw", "gdansk", "poznan"),
    "PT": ("lisbon", "lisboa", "lisbonne", "porto"),
    "RO": ("bucharest", "bucuresti", "cluj-napoca", "cluj"),
    "RS": ("belgrade", "beograd"),
    "SE": ("stockholm", "gothenburg", "goteborg", "malmo", "lund", "uppsala"),
    "TW": ("taipei", "hsinchu", "taichung", "kaohsiung"),
    "US": (
        "san francisco",
        "new york",
        "new york city",
        "nyc",
        "sf",
        "seattle",
        "boston",
        "austin",
        "chicago",
        "los angeles",
        "palo alto",
        "mountain view",
        "menlo park",
        "sunnyvale",
        "san jose",
        "santa clara",
        "cupertino",
        "redmond",
        "bellevue",
        "san diego",
        "denver",
        "atlanta",
        "dallas",
        "houston",
        "miami",
        "pittsburgh",
        "philadelphia",
        "washington",
        "south san francisco",
        "sf bay area",
        "bay area",
    ),
}

# Une ville, un nom : formes locales et graphies des sources → la forme gardée.
_CITY_ALIASES: dict[str, str] = {
    "munchen": "munich",
    "muenchen": "munich",
    "zuerich": "zurich",
    "geneve": "geneva",
    "genf": "geneva",
    "wien": "vienna",
    "vienne": "vienna",
    "koln": "cologne",
    "lisboa": "lisbon",
    "lisbonne": "lisbon",
    "bruxelles": "brussels",
    "brussel": "brussels",
    "milano": "milan",
    "roma": "rome",
    "torino": "turin",
    "warszawa": "warsaw",
    "varsovie": "warsaw",
    "praha": "prague",
    "kobenhavn": "copenhagen",
    "copenhague": "copenhagen",
    "den haag": "the hague",
    "tel aviv-yafo": "tel aviv",
    "tel-aviv": "tel aviv",
    "new york city": "new york",
    "nyc": "new york",
    "bangalore": "bengaluru",
    "frankfurt am main": "frankfurt",
    "goteborg": "gothenburg",
    "bucuresti": "bucharest",
    "beograd": "belgrade",
    "londres": "london",
    "barcelone": "barcelona",
    "bale": "basel",
    "berne": "bern",
    "luzern": "lucerne",
    "anvers": "antwerp",
    "gent": "ghent",
    "athenes": "athens",
    "nurnberg": "nuremberg",
    "cracow": "krakow",
    "gurgaon": "gurugram",
    "sf": "san francisco",
}
# Villes écrites dans une autre écriture par Indeed (« 上海市, C23, CN »).
_NATIVE_CITIES: dict[str, str] = {
    "上海市": "shanghai",
    "上海": "shanghai",
    "北京市": "beijing",
    "北京": "beijing",
    "深圳市": "shenzhen",
    "深圳": "shenzhen",
    "杭州市": "hangzhou",
    "广州市": "guangzhou",
    "תל אביב -יפו": "tel aviv",
    "תל אביב-יפו": "tel aviv",
    "תל אביב": "tel aviv",
    "서울": "seoul",
    "東京都": "tokyo",
    "東京": "tokyo",
}
_REMOTE_WORDS = frozenset(
    {"remote", "online", "worldwide", "anywhere", "virtual", "teletravail", "distributed"}
)
_DISTRICT_RE = re.compile(r"\s+\d{1,2}(?:er|e|eme)?$")  # « Paris 1er », « Lyon 3e »

# Segments qui ne disent pas OÙ : mode de travail, bureau, vide.
_NOISE = frozenset(
    {
        "",
        "remote",
        "hybrid",
        "hybride",
        "online",
        "onsite",
        "on-site",
        "in-office",
        "office",
        "hq",
        "n/a",
        "na",
        "teletravail",
        "distributed",
        "flexible",
        "anywhere",
        "worldwide",
        "virtual",
    }
)
_PREFIXES = ("greater ", "region de ", "ville de ", "grand ", "remote ", "metropole de ")
_SUFFIXES = (
    " metropolitan region",
    " metropolitan area",
    " bay area",
    " area",
    " region",
    " et peripherie",
    " office",
    " hq",
    " remote",
    " city",
)
# Plusieurs lieux dans un libellé.
_SPLIT_PLACES = re.compile(r"\s*(?:;|\||\s/\s|\sor\s|\sou\s|\sand\s)\s*", re.IGNORECASE)
# Séparateurs à l'intérieur d'un lieu : virgule, puce, tiret espacé, parenthèses.
_SPLIT_SEGMENTS = re.compile(r"\s*(?:,|•|\s[-–—]\s|\(|\))\s*")


# Lettres qui ne se décomposent pas en « lettre + accent » : sans cette table elles
# disparaissaient (« Wrocław » → « wrocaw », « København » → « kbenhavn »).
_PLAIN_LETTERS = str.maketrans(
    {
        "ł": "l",
        "Ł": "L",
        "ø": "o",
        "Ø": "O",
        "đ": "d",
        "Đ": "D",
        "ß": "ss",
        "æ": "ae",
        "Æ": "AE",
        "œ": "oe",
        "Œ": "OE",
        "ı": "i",
    }
)


def _fold(text: str) -> str:
    """Minuscules, sans accents, espaces compactés."""
    text = text.translate(_PLAIN_LETTERS)
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"\s+", " ", plain).strip().lower()


def _index(table: dict[str, tuple[str, ...]]) -> dict[str, str]:
    return {_fold(name): code for code, names in table.items() for name in names}


_COUNTRY_BY_NAME = _index(_COUNTRIES)
_COUNTRY_BY_CITY = _index(_CITIES)
_US_STATE_NAMES = frozenset(_US_STATES.values())


def _bare(segment: str) -> str:
    """Segment sans ses habillages (« Greater … Area », « … Office », « Remote … »)."""
    changed = True
    while changed:
        changed = False
        for prefix in _PREFIXES:
            if segment.startswith(prefix):
                segment, changed = segment[len(prefix) :].strip(), True
        for suffix in _SUFFIXES:
            if segment.endswith(suffix) and segment not in _COUNTRY_BY_CITY:
                segment, changed = segment[: -len(suffix)].strip(), True
    return segment


def _code(segment: str) -> str | None:
    """« de » → « DE » si le segment est un code de deux lettres (« d.c. » → « DC »)."""
    letters = segment.replace(".", "")
    return letters.upper() if len(letters) == 2 and letters.isalpha() else None


def _country_of_place(place: str) -> str | None:
    segments = [
        s for s in (_bare(_fold(s)) for s in _SPLIT_SEGMENTS.split(place)) if s not in _NOISE
    ]
    if not segments:
        return None
    for segment in segments:
        if segment in _COUNTRY_BY_NAME:
            return _COUNTRY_BY_NAME[segment]
    code = _code(segments[-1]) if len(segments) > 1 else None
    city = _COUNTRY_BY_CITY.get(segments[0])
    if code and len(segments) >= 3 and code in _COUNTRIES:
        return code
    if code and len(segments) == 2:
        if code in _US_STATES:
            state_cities = _COUNTRY_BEFORE_STATE.get(code)
            if city == code or (state_cities is not None and segments[0] not in state_cities):
                return code
            return "US"
        if code in _COUNTRIES:
            return city or code  # « Bern, BE », « St. Gallen, SG » : la ville tranche
        if code in _CA_PROVINCES:
            return "CA"
    for segment in segments:
        if segment in _COUNTRY_BY_CITY:
            return _COUNTRY_BY_CITY[segment]
    lone = _code(segments[0]) if len(segments) == 1 else None
    if lone and (lone in _COUNTRIES) != (lone in _US_STATES):  # « CA » seul reste ambigu
        return lone if lone in _COUNTRIES else "US"
    if any(segment in _US_STATE_NAMES for segment in segments):
        return "US"
    return None


def _city(raw: str) -> str:
    """Un segment de lieu sous un nom de ville unique ; « remote » ; vide si rien."""
    raw = raw.strip()
    if raw in _NATIVE_CITIES:
        return _NATIVE_CITIES[raw]
    folded = _fold(raw) or raw.lower()
    if _REMOTE_WORDS & set(folded.split()):
        return "remote"
    city = _DISTRICT_RE.sub("", _bare(folded))
    return _CITY_ALIASES.get(city, city)


def _known_city(raw: str) -> str | None:
    """La ville que ce segment NOMME, sans rien lui retirer : « San Francisco Bay Area » est
    une région, pas San Francisco."""
    raw = raw.strip()
    city = _NATIVE_CITIES.get(raw)
    if city is None:
        folded = _DISTRICT_RE.sub("", _fold(raw))
        city = _CITY_ALIASES.get(folded, folded)
    return city if city in _COUNTRY_BY_CITY else None


# Villes-États : leur nom est celui d'un pays, mais dans une liste de villes c'en est une.
_CITY_STATES = {"hong kong": "HK", "singapore": "SG", "luxembourg": "LU", "monaco": "MC"}


def _listed(place: str) -> list[tuple[str, str]] | None:
    """(ville, pays) de chaque lieu d'un libellé écrit comme une LISTE — « London, Paris,
    Hong Kong, Tokyo » : une page carrière met dans une ligne ce qu'un agrégateur éclate en
    une ligne par ville. None pour un lieu seul (« Paris, Île-de-France, France »).

    Une liste, c'est au moins deux villes connues de pays DIFFÉRENTS. Deux villes d'un même
    pays ressemblent trop à « ville, région » (« Seattle, Washington », « Winterthur,
    Zurich ») : dans le doute, un seul lieu. Après une première ville, le nom d'un État
    américain est l'État (« Vancouver, Washington », « Rome, New York ») ; il ne redevient
    une ville que dans un libellé que deux autres villes ont déjà établi comme une liste."""
    named: list[tuple[str, str, bool]] = []  # (ville, pays, sans ambiguïté), dans l'ordre
    segments = [s for s in _SPLIT_SEGMENTS.split(place) if s.strip()]
    for position, segment in enumerate(segments):
        folded = _fold(segment)
        city = _known_city(segment)
        if city:
            named.append(
                (city, _COUNTRY_BY_CITY[city], not position or folded not in _US_STATE_NAMES)
            )
        elif folded in _CITY_STATES:
            named.append((folded, _CITY_STATES[folded], True))
    sure = {(name, country) for name, country, unambiguous in named if unambiguous}
    if len({name for name, _ in sure}) < 2 or len({country for _, country in sure}) < 2:
        return None
    return list(dict.fromkeys((name, country) for name, country, _ in named))


def _one_city(place: str) -> str:
    """Ville d'un lieu seul : son premier segment — sauf « Switzerland, Zurich » (le pays
    d'abord, la ville ensuite), où c'est la ville."""
    segments = _SPLIT_SEGMENTS.split(place)
    first = segments[0].strip()
    country = _COUNTRY_BY_NAME.get(_fold(first))
    if country:
        for other in segments[1:]:
            city = _known_city(other)
            if city and _COUNTRY_BY_CITY[city] == country:
                return city
    return _city(first)


@lru_cache(maxsize=8192)
def _places(location: str | None) -> tuple[tuple[str, str | None], ...]:
    """(ville, pays) de chaque lieu nommé par le libellé, dans l'ordre."""
    found: list[tuple[str, str | None]] = []
    for place in _SPLIT_PLACES.split(location or ""):
        listed = _listed(place)
        found += listed if listed is not None else [(_one_city(place), _country_of_place(place))]
    return tuple(dict.fromkeys(found))


def countries_of(location: str | None) -> tuple[str, ...]:
    """Pays (ISO-2) nommés par le libellé de lieu, dans l'ordre ; vide si rien ne se lit."""
    return tuple(dict.fromkeys(country for _, country in _places(location) if country))


def city_keys(location: str | None) -> tuple[str, ...]:
    """Villes du libellé, chacune sous un nom unique : une annonce à plusieurs lieux en a
    plusieurs. « remote » ; vide si rien."""
    return tuple(dict.fromkeys(city for city, _ in _places(location) if city))


def city_key(location: str | None) -> str:
    """Ville du premier lieu du libellé, sous un nom unique ; « remote » ; vide si rien."""
    places = _places(location)
    return places[0][0] if places else ""


# Régions qu'une annonce donne à la place d'une ville (sitemap de Citadel : « Europe », « Asia »).
# Ce qu'une annonce d'employeur appelle « Europe » : l'UE / EEE, le Royaume-Uni et la Suisse.
# Une région ne nomme jamais un pays : elle dit seulement où le poste PEUT être.
REGIONS: dict[str, tuple[str, frozenset[str]]] = {
    "europe": ("Europe", EU_EEA | {"GB", "CH"}),
    "asia": ("Asie", frozenset({"CN", "HK", "SG", "JP", "KR", "TW", "IN", "MY", "TH", "ID",
                                 "PH", "VN"})),
    "apac": ("Asie-Pacifique", frozenset({"CN", "HK", "SG", "JP", "KR", "TW", "IN", "MY", "TH",
                                           "ID", "PH", "VN", "AU", "NZ"})),
}
_REGION_NAMES = {"europe": "europe", "asia": "asia", "apac": "apac", "asia pacific": "apac",
                 "asia-pacific": "apac"}


def region_of(location: str | None) -> str | None:
    """« Europe » → « europe » ; une région seule, rien d'autre (« Paris, Europe » est Paris)."""
    return _REGION_NAMES.get(_fold(str(location or "")).strip(" ,.()"))
