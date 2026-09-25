"""Bruits déterministes (numpy + scipy) partagés par les scripts de la landing.

Tout est seedé : deux exécutions donnent exactement les mêmes pixels.
- value_noise : bruit de valeurs interpolé (cubique), périodique (mode wrap) → textures tuilables.
- fbm / ridged : sommes d'octaves.
- noise_1d_periodic : bruit 1D périodique (pour moduler le long d'un contour, paramétré par l'angle).
"""

from __future__ import annotations

import numpy as np
from scipy.ndimage import map_coordinates


def value_noise(shape: tuple[int, int], period: tuple[int, int], rng: np.random.Generator) -> np.ndarray:
    """Bruit de valeurs dans [-1, 1], périodique sur `shape` si period divise shape."""
    h, w = shape
    ph, pw = max(2, int(period[0])), max(2, int(period[1]))
    gh, gw = max(2, round(h / ph)), max(2, round(w / pw))
    grid = rng.uniform(-1.0, 1.0, size=(gh, gw))
    ys = (np.arange(h) / h) * gh
    xs = (np.arange(w) / w) * gw
    coords = np.array(np.meshgrid(ys, xs, indexing="ij"))
    out = map_coordinates(grid, coords, order=3, mode="wrap")
    return np.clip(out, -1.0, 1.0)


def fbm(
    shape: tuple[int, int],
    base_period: float,
    rng: np.random.Generator,
    octaves: int = 5,
    lacunarity: float = 2.0,
    gain: float = 0.5,
) -> np.ndarray:
    """fBm normalisé dans [-1, 1]."""
    out = np.zeros(shape, dtype=np.float64)
    amp, total, period = 1.0, 0.0, float(base_period)
    for _ in range(octaves):
        out += amp * value_noise(shape, (period, period), rng)
        total += amp
        amp *= gain
        period /= lacunarity
        if period < 2:
            break
    return out / total


def ridged(
    shape: tuple[int, int],
    base_period: float,
    rng: np.random.Generator,
    octaves: int = 4,
    lacunarity: float = 2.0,
    gain: float = 0.5,
) -> np.ndarray:
    """Bruit « crêté » (1 - |n|) dans [0, 1] : arêtes vives, pour les accrocs."""
    out = np.zeros(shape, dtype=np.float64)
    amp, total, period = 1.0, 0.0, float(base_period)
    for _ in range(octaves):
        n = 1.0 - np.abs(value_noise(shape, (period, period), rng))
        out += amp * n
        total += amp
        amp *= gain
        period /= lacunarity
        if period < 2:
            break
    return out / total


def noise_1d_periodic(n: int, cells: int, rng: np.random.Generator, octaves: int = 4, gain: float = 0.5) -> np.ndarray:
    """Bruit 1D périodique (n échantillons sur un tour), dans [-1, 1]."""
    out = np.zeros(n, dtype=np.float64)
    amp, total, c = 1.0, 0.0, max(2, int(cells))
    for _ in range(octaves):
        grid = rng.uniform(-1.0, 1.0, size=c)
        xs = (np.arange(n) / n) * c
        out += amp * map_coordinates(grid, [xs], order=3, mode="wrap")
        total += amp
        amp *= gain
        c *= 2
    return np.clip(out / total, -1.0, 1.0)


def smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)
