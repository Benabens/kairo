/**
 * Exercices INVENTÉS par Kairo, publics, jouables dans « S'entraîner ». Écrits à partir des
 * seuls descriptifs publics des tours (familles : code sur données de marché, probabilités,
 * statistiques, tenue de marché) — jamais d'après le contenu d'un test capturé par un compte.
 * Leurs solutions de référence vivent dans les tests (`__tests__/prep-solutions.mts`).
 */
import type { CatalogExercise } from "../types";

const PANDAS = ["import numpy as np", "import pandas as pd"];

export const EXERCISES: CatalogExercise[] = [
  {
    key: "minute-bars",
    title: "Barres d'une minute",
    difficulty: "medium",
    tags: ["pandas-market"],
    summary: "Agréger des transactions en barres d'une minute (ouverture, plus haut, plus bas, clôture, volume).",
    statement:
      "trades contient une transaction par ligne : timestamp (date et heure), price (prix) et quantity (quantité).\n\n" +
      "Écris minute_bars(trades) qui rend une barre par minute où il y a eu au moins une transaction, indexée par le début " +
      "de la minute, avec les colonnes open, high, low, close et volume (somme des quantités).",
    rules: [
      "Les transactions arrivent dans le désordre : l'ordre du temps fait foi.",
      "Une minute sans transaction n'a pas de barre (rien n'est rempli).",
      "open et close sont le premier et le dernier prix de la minute, dans l'ordre du temps.",
      "Pas de boucle Python sur les lignes.",
    ],
    signature: "minute_bars(trades: pd.DataFrame) -> pd.DataFrame",
    imports: PANDAS,
    exampleTests: `import pandas as pd


def test_une_minute():
    trades = pd.DataFrame({
        "timestamp": pd.to_datetime(["2026-01-05 09:00:10", "2026-01-05 09:00:50", "2026-01-05 09:00:30"]),
        "price": [100.0, 101.0, 102.0],
        "quantity": [5, 1, 2],
    })
    bars = minute_bars(trades)
    assert list(bars.columns) == ["open", "high", "low", "close", "volume"]
    row = bars.iloc[0]
    assert (row["open"], row["high"], row["low"], row["close"], row["volume"]) == (100.0, 102.0, 100.0, 101.0, 8)


def test_minute_sans_transaction():
    trades = pd.DataFrame({
        "timestamp": pd.to_datetime(["2026-01-05 09:00:10", "2026-01-05 09:02:00"]),
        "price": [100.0, 99.0],
        "quantity": [1, 1],
    })
    assert len(minute_bars(trades)) == 2
`,
    timeLimitMinutes: 20,
  },
  {
    key: "rolling-vwap",
    title: "Prix moyen pondéré glissant, par actif",
    difficulty: "medium",
    tags: ["pandas-market"],
    summary: "Le prix moyen pondéré par les quantités des dernières transactions, actif par actif.",
    statement:
      "trades a les colonnes asset, timestamp, price et quantity.\n\n" +
      "Écris rolling_vwap(trades, window) qui rend, pour chaque transaction, le prix moyen pondéré par les quantités des " +
      "window dernières transactions DU MÊME actif (elle comprise), dans l'ordre du temps. La série rendue a le même " +
      "index que trades.",
    rules: [
      "Tant qu'un actif a moins de window transactions, la moyenne porte sur celles qui existent.",
      "Les actifs ne se mélangent jamais.",
      "L'ordre des lignes de trades n'est pas forcément celui du temps.",
    ],
    signature: "rolling_vwap(trades: pd.DataFrame, window: int) -> pd.Series",
    imports: PANDAS,
    exampleTests: `import pandas as pd


def test_deux_actifs():
    trades = pd.DataFrame({
        "asset": ["A", "B", "A", "A"],
        "timestamp": pd.to_datetime(["2026-01-05 09:00", "2026-01-05 09:01", "2026-01-05 09:02", "2026-01-05 09:03"]),
        "price": [10.0, 50.0, 20.0, 30.0],
        "quantity": [1, 2, 3, 1],
    })
    assert rolling_vwap(trades, window=2).round(4).tolist() == [10.0, 50.0, 17.5, 22.5]
`,
    timeLimitMinutes: 20,
  },
  {
    key: "book-imbalance",
    title: "Déséquilibre du carnet",
    difficulty: "medium",
    tags: ["pandas-market"],
    summary: "Mesurer, actif par actif, la part des cotations nettement déséquilibrées.",
    statement:
      "quotes a les colonnes asset, bid_size et ask_size (une ligne par cotation). Le déséquilibre d'une cotation vaut " +
      "(bid_size − ask_size) / (bid_size + ask_size).\n\n" +
      "Écris imbalance_share(quotes, threshold) qui rend, pour chaque actif, la part de ses cotations dont le déséquilibre " +
      "dépasse strictement threshold en valeur absolue, arrondie à 4 décimales, dans un dict {actif: part}.",
    rules: [
      "Une cotation où bid_size + ask_size vaut 0 n'a pas de déséquilibre : elle ne compte ni au numérateur ni au dénominateur.",
      "Un actif dont aucune cotation n'a de déséquilibre vaut 0.0.",
      "Vectorisé : pas de boucle sur les lignes.",
    ],
    signature: "imbalance_share(quotes: pd.DataFrame, threshold: float) -> dict",
    imports: PANDAS,
    exampleTests: `import pandas as pd


def test_parts():
    quotes = pd.DataFrame({
        "asset": ["A", "A", "A", "B", "B"],
        "bid_size": [9, 5, 0, 1, 0],
        "ask_size": [1, 5, 0, 1, 0],
    })
    assert imbalance_share(quotes, 0.5) == {"A": 0.5, "B": 0.0}
`,
    timeLimitMinutes: 20,
  },
  {
    key: "max-drawdown",
    title: "Perte maximale depuis un sommet",
    difficulty: "medium",
    tags: ["pandas-market"],
    summary: "Trouver la plus forte baisse d'un portefeuille, avec la date du sommet et celle du creux.",
    statement:
      "equity est une série des valeurs d'un portefeuille, indexée par date, dans l'ordre. À une date, la perte depuis " +
      "un sommet vaut valeur / plus haut atteint jusque-là − 1.\n\n" +
      "Écris max_drawdown(equity) qui rend (perte, sommet, creux) : la perte la plus forte (un nombre ≤ 0 arrondi à " +
      "4 décimales), la date du sommet qui la précède et la date où elle est atteinte.",
    rules: [
      "Une série qui ne baisse jamais rend (0.0, première date, première date).",
      "En cas d'égalité, la première date l'emporte.",
    ],
    signature: "max_drawdown(equity: pd.Series) -> tuple",
    imports: PANDAS,
    exampleTests: `import pandas as pd


def test_creux():
    equity = pd.Series([100.0, 120.0, 90.0, 130.0, 117.0], index=pd.date_range("2026-01-01", periods=5))
    perte, sommet, creux = max_drawdown(equity)
    assert perte == -0.25
    assert (sommet, creux) == (pd.Timestamp("2026-01-02"), pd.Timestamp("2026-01-03"))
`,
    timeLimitMinutes: 15,
  },
  {
    key: "average-cost-pnl",
    title: "Résultat réalisé au coût moyen",
    difficulty: "hard",
    tags: ["market-making"],
    summary: "Suivre une position et son prix moyen à travers des exécutions, et en tirer le résultat réalisé.",
    statement:
      "fills a les colonnes side (« buy » ou « sell »), price et quantity (> 0), dans l'ordre d'exécution. La position " +
      "démarre à 0.\n\n" +
      "Au coût moyen : un échange qui agrandit la position (achat d'une position longue, vente d'une courte) recalcule " +
      "son prix moyen ; un échange qui la réduit réalise quantité réduite × (prix − prix moyen) pour une position longue, " +
      "et quantité réduite × (prix moyen − prix) pour une courte.\n\n" +
      "Écris realized_pnl(fills) qui rend le résultat réalisé total, arrondi à 2 décimales.",
    rules: [
      "Un échange peut traverser zéro : il ferme la position, puis ouvre l'autre sens avec le reste, au prix de l'échange.",
      "Le résultat latent de la position finale ne compte pas.",
    ],
    signature: "realized_pnl(fills: pd.DataFrame) -> float",
    imports: PANDAS,
    exampleTests: `import pandas as pd


def test_aller_retour():
    fills = pd.DataFrame({"side": ["buy", "buy", "sell"], "price": [100.0, 110.0, 120.0], "quantity": [1, 1, 2]})
    assert realized_pnl(fills) == 30.0


def test_traverse_zero():
    fills = pd.DataFrame({"side": ["buy", "sell", "buy"], "price": [100.0, 105.0, 101.0], "quantity": [2, 3, 1]})
    assert realized_pnl(fills) == 14.0
`,
    timeLimitMinutes: 25,
  },
  {
    key: "inventory-skew",
    title: "Cotation décalée par l'inventaire",
    difficulty: "medium",
    tags: ["market-making"],
    summary: "Déplacer ses deux prix selon l'inventaire, et cesser de coter le côté qui l'aggraverait.",
    statement:
      "Un teneur de marché cote autour d'un prix de référence mid, avec un demi-écart half_spread. Plus il est long, plus " +
      "il baisse ses deux prix pour attirer les acheteurs (et inversement).\n\n" +
      "Écris quotes(mid, half_spread, inventory, max_inventory, skew) qui rend (bid, ask) avec : " +
      "centre = mid − skew × half_spread × inventory / max_inventory, bid = centre − half_spread, ask = centre + half_spread. " +
      "Quand |inventory| ≥ max_inventory, le côté qui agrandirait encore l'inventaire n'est plus coté (None). Prix arrondis " +
      "à 4 décimales.",
    rules: ["Trop long : plus de bid. Trop court : plus d'ask.", "max_inventory est strictement positif."],
    signature: "quotes(mid: float, half_spread: float, inventory: int, max_inventory: int, skew: float) -> tuple",
    imports: [],
    exampleTests: `def test_neutre():
    assert quotes(100.0, 0.5, 0, 10, 1.0) == (99.5, 100.5)


def test_long():
    assert quotes(100.0, 0.5, 5, 10, 1.0) == (99.25, 100.25)


def test_trop_long():
    assert quotes(100.0, 0.5, 10, 10, 1.0) == (None, 100.0)
`,
    timeLimitMinutes: 15,
  },
  {
    key: "at-least-one-six",
    title: "Au moins un six",
    difficulty: "easy",
    tags: ["probability"],
    summary: "La probabilité exacte d'obtenir au moins un six en lançant n dés.",
    statement:
      "On lance n dés équilibrés à six faces. Écris p_at_least_one_six(n) qui rend la probabilité exacte d'obtenir au " +
      "moins un six.",
    rules: ["Résultat exact : une Fraction, jamais un nombre à virgule.", "n vaut au moins 1."],
    signature: "p_at_least_one_six(n: int) -> Fraction",
    imports: ["from fractions import Fraction"],
    exampleTests: `from fractions import Fraction


def test_un_de():
    assert p_at_least_one_six(1) == Fraction(1, 6)


def test_quatre_des():
    assert p_at_least_one_six(4) == Fraction(671, 1296)
`,
    timeLimitMinutes: 10,
  },
  {
    key: "bayes-positive-test",
    title: "Test positif : malade ou pas ?",
    difficulty: "easy",
    tags: ["probability"],
    summary: "La probabilité d'être malade sachant qu'un test est positif (formule de Bayes).",
    statement:
      "Une maladie touche une proportion prevalence de la population. Un test la détecte avec une sensibilité " +
      "sensitivity (probabilité d'un résultat positif chez un malade) et une spécificité specificity (probabilité d'un " +
      "résultat négatif chez une personne saine).\n\n" +
      "Écris p_sick_given_positive(prevalence, sensitivity, specificity) qui rend la probabilité d'être malade sachant " +
      "que le test est positif.",
    rules: ["Les trois paramètres sont dans [0, 1].", "Si aucun résultat positif n'est possible, rendre 0.0."],
    signature: "p_sick_given_positive(prevalence: float, sensitivity: float, specificity: float) -> float",
    imports: [],
    exampleTests: `import math


def test_maladie_rare():
    assert math.isclose(p_sick_given_positive(0.01, 0.99, 0.95), 1 / 6)


def test_jamais_positif():
    assert p_sick_given_positive(0.0, 0.9, 1.0) == 0.0
`,
    timeLimitMinutes: 10,
  },
  {
    key: "expected-max-two-dice",
    title: "Le plus grand de deux dés",
    difficulty: "easy",
    tags: ["probability"],
    summary: "L'espérance exacte du maximum de deux dés.",
    statement:
      "On lance deux dés équilibrés à faces faces chacun, numérotées de 1 à faces. Écris expected_max(faces) qui rend " +
      "l'espérance exacte du plus grand des deux résultats.",
    rules: ["Résultat exact : une Fraction.", "Cherche P(max ≤ k) avant P(max = k)."],
    signature: "expected_max(faces: int) -> Fraction",
    imports: ["from fractions import Fraction"],
    exampleTests: `from fractions import Fraction


def test_pieces():
    assert expected_max(2) == Fraction(7, 4)


def test_des_classiques():
    assert expected_max(6) == Fraction(161, 36)
`,
    timeLimitMinutes: 10,
  },
  {
    key: "three-heads-run",
    title: "Trois piles d'affilée",
    difficulty: "hard",
    tags: ["probability"],
    summary: "La probabilité de voir au moins trois piles consécutifs en n lancers.",
    statement:
      "On lance n fois une pièce équilibrée. Écris p_three_heads_run(n) qui rend la probabilité exacte d'obtenir au " +
      "moins une fois trois piles consécutifs.",
    rules: ["n peut valoir 0 : la probabilité est nulle.", "Résultat exact : une Fraction.", "Pense par états : combien de piles d'affilée à la fin de la suite ?"],
    signature: "p_three_heads_run(n: int) -> Fraction",
    imports: ["from fractions import Fraction"],
    exampleTests: `from fractions import Fraction


def test_trop_court():
    assert p_three_heads_run(2) == 0


def test_trois_et_quatre():
    assert p_three_heads_run(3) == Fraction(1, 8)
    assert p_three_heads_run(4) == Fraction(3, 16)
`,
    timeLimitMinutes: 20,
  },
  {
    key: "least-squares-line",
    title: "Régression linéaire à la main",
    difficulty: "medium",
    tags: ["statistics"],
    summary: "Ajuster une droite par les moindres carrés, et dire à quel point elle explique les données.",
    statement:
      "Écris fit_line(x, y) qui ajuste y ≈ a + b·x par les moindres carrés ordinaires, sans scikit-learn ni np.polyfit, " +
      "et rend (a, b, r2) arrondis à 4 décimales, r2 étant le coefficient de détermination.",
    rules: ["x et y sont des tableaux numpy de même longueur (au moins deux points).", "Si x est constant, la pente n'existe pas : lever ValueError."],
    signature: "fit_line(x: np.ndarray, y: np.ndarray) -> tuple",
    imports: ["import numpy as np"],
    exampleTests: `import numpy as np


def test_droite_exacte():
    x = np.array([0.0, 1.0, 2.0, 3.0])
    assert fit_line(x, 1.0 + 2.0 * x) == (1.0, 2.0, 1.0)


def test_x_constant():
    try:
        fit_line(np.array([1.0, 1.0]), np.array([2.0, 3.0]))
    except ValueError:
        return
    assert False, "ValueError attendue"
`,
    timeLimitMinutes: 15,
  },
  {
    key: "walk-forward",
    title: "Valider sans regarder le futur",
    difficulty: "medium",
    tags: ["statistics"],
    summary: "Découper une série temporelle en plis d'entraînement et de test qui ne trichent pas.",
    statement:
      "Pour valider un modèle sur une série temporelle de n observations, on la découpe en plis à fenêtre croissante : " +
      "le pli k s'entraîne sur les observations [0, train_start + k × step) et se teste sur les step suivantes.\n\n" +
      "Écris walk_forward(n, train_start, step) qui rend la liste des plis, chacun un couple (indices d'entraînement, " +
      "indices de test) en listes d'entiers, tant que le pli de test tient en entier dans la série.",
    rules: ["Jamais un indice de test avant un indice d'entraînement.", "Un pli de test incomplet en fin de série est abandonné."],
    signature: "walk_forward(n: int, train_start: int, step: int) -> list",
    imports: [],
    exampleTests: `def test_plis():
    assert walk_forward(7, 3, 2) == [([0, 1, 2], [3, 4]), ([0, 1, 2, 3, 4], [5, 6])]


def test_rien_qui_tienne():
    assert walk_forward(4, 3, 2) == []
`,
    timeLimitMinutes: 15,
  },
];
