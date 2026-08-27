"""Геодезичні утиліти для роботи з координатами WGS-84."""

from __future__ import annotations

import math

EARTH_RADIUS_M = 6_371_000.0


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Відстань між двома точками по поверхні Землі, метри."""
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(a))


def bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Азимут руху з точки 1 у точку 2, градуси [0, 360)."""
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_lambda = math.radians(lon2 - lon1)
    y = math.sin(d_lambda) * math.cos(phi2)
    x = math.cos(phi1) * math.sin(phi2) - math.sin(phi1) * math.cos(phi2) * math.cos(d_lambda)
    return (math.degrees(math.atan2(y, x)) + 360.0) % 360.0


def lerp_point(
    lat1: float, lon1: float, lat2: float, lon2: float, t: float
) -> tuple[float, float]:
    """Лінійна інтерполяція між точками. На міських дистанціях (<2 км)
    похибка проти ортодромії менша за метр, тому складніша формула не потрібна."""
    t = min(1.0, max(0.0, t))
    return (lat1 + (lat2 - lat1) * t, lon1 + (lon2 - lon1) * t)


def distance_point_to_segment_m(
    plat: float, plon: float, alat: float, alon: float, blat: float, blon: float
) -> float:
    """Найкоротша відстань від точки P до відрізка AB у метрах.

    Координати проєктуються на локальну площину (рівнокутна проєкція
    відносно широти A) — для кварталу міста цього достатньо.
    """
    k_lon = math.cos(math.radians(alat))
    ax, ay = 0.0, 0.0
    bx = (blon - alon) * k_lon
    by = blat - alat
    px = (plon - alon) * k_lon
    py = plat - alat

    seg_len_sq = bx * bx + by * by
    if seg_len_sq == 0.0:
        t = 0.0
    else:
        t = min(1.0, max(0.0, (px * bx + py * by) / seg_len_sq))

    cx, cy = ax + bx * t, ay + by * t
    d_deg = math.hypot(px - cx, py - cy)
    return math.radians(d_deg) * EARTH_RADIUS_M
