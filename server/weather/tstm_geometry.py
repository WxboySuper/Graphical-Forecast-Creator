"""Mask-to-polygon geometry for the Auto-TSTM generator.

Turns the calibrated thunder probability mask into smoothed, land-clipped
GeoJSON polygons on the SPC_POST grid.  Split out of generate_tstm.py so the
generator module stays focused on source windows, GRIB loading, and the
response contract.
"""

from __future__ import annotations

import math
import warnings
from typing import Any

import numpy as np


def grid_point_to_lon_lat(lat: np.ndarray, lon: np.ndarray, row: float, col: float) -> tuple[float, float]:
    max_row = lat.shape[0] - 1
    max_col = lat.shape[1] - 1
    r0 = int(np.clip(math.floor(row), 0, max_row))
    c0 = int(np.clip(math.floor(col), 0, max_col))
    return float(lon[r0, c0]), float(lat[r0, c0])


def clean_mask(mask: np.ndarray) -> np.ndarray:
    from skimage import morphology

    with warnings.catch_warnings():
        warnings.simplefilter("ignore", FutureWarning)
        cleaned = morphology.remove_small_objects(mask.astype(bool), 8)
        cleaned = morphology.closing(cleaned, morphology.disk(2))
        cleaned = morphology.opening(cleaned, morphology.disk(1))
        cleaned = morphology.remove_small_holes(cleaned, 36)
        cleaned = morphology.remove_small_objects(cleaned, 12)
    cleaned[0, :] = cleaned[-1, :] = cleaned[:, 0] = cleaned[:, -1] = False
    return cleaned


def conus_land_clip_geometry() -> Any:
    from shapely.geometry import Polygon
    # fmt: off
    coords = [
        (-124.8, 48.9), (-122.8, 49.0), (-117.0, 49.1), (-111.0, 49.1),
        (-104.0, 49.0), (-96.0, 49.0), (-89.0, 48.8), (-82.5, 46.4),
        (-75.0, 44.9), (-67.0, 47.3), (-66.8, 45.0), (-69.0, 43.5),
        (-70.5, 42.5), (-72.8, 41.1), (-74.8, 40.3), (-75.5, 38.8),
        (-76.2, 36.6), (-77.6, 34.6), (-79.0, 33.1), (-80.4, 31.0),
        (-81.0, 29.6), (-80.4, 27.6), (-80.0, 25.2), (-81.1, 24.5),
        (-82.8, 24.7), (-83.2, 25.8), (-83.2, 27.0), (-82.8, 28.1),
        (-83.3, 29.2), (-84.7, 29.8), (-86.0, 30.2), (-87.6, 30.3),
        (-89.2, 30.1), (-91.4, 29.2), (-93.7, 29.7), (-95.7, 29.2),
        (-97.2, 25.8), (-99.2, 26.4), (-100.4, 28.4), (-101.8, 29.0),
        (-103.2, 29.0), (-104.9, 30.2), (-106.5, 31.8), (-111.1, 31.3),
        (-114.8, 32.7), (-117.2, 32.5), (-119.8, 34.1), (-121.2, 36.4),
        (-122.6, 38.1), (-124.0, 41.6), (-124.6, 45.6), (-124.8, 48.9),
    ]
    # fmt: on
    return Polygon(coords).buffer(0)


def smooth_and_clip_geometry(geometry: Any) -> Any:
    clip = conus_land_clip_geometry()
    smoothed = smooth_geometry(geometry)
    smoothed = smoothed.buffer(0.45, join_style=1).buffer(-0.32, join_style=1)
    smoothed = smooth_geometry(smoothed)
    smoothed = smoothed.simplify(0.08, preserve_topology=True)
    return smoothed.intersection(clip).buffer(0)


def chaikin_ring(coordinates: list[tuple[float, float]], iterations: int = 2) -> list[tuple[float, float]]:
    if len(coordinates) < 4:
        return coordinates
    ring = coordinates[:-1] if coordinates[0] == coordinates[-1] else coordinates
    for _ in range(iterations):
        refined = []
        for index, point in enumerate(ring):
            next_point = ring[(index + 1) % len(ring)]
            refined.append((0.75 * point[0] + 0.25 * next_point[0], 0.75 * point[1] + 0.25 * next_point[1]))
            refined.append((0.25 * point[0] + 0.75 * next_point[0], 0.25 * point[1] + 0.75 * next_point[1]))
        ring = refined
    return ring + [ring[0]]


def smooth_geometry(geometry: Any) -> Any:
    from shapely.geometry import MultiPolygon, Polygon

    if geometry.is_empty:
        return geometry
    if geometry.geom_type == "Polygon":
        exterior = chaikin_ring(list(geometry.exterior.coords), 2)
        holes = [chaikin_ring(list(interior.coords), 1) for interior in geometry.interiors]
        return Polygon(exterior, holes).buffer(0)
    if geometry.geom_type == "MultiPolygon":
        return MultiPolygon([smooth_geometry(part) for part in geometry.geoms if not part.is_empty]).buffer(0)
    return geometry


def grid_near_land_mask(lat: np.ndarray, lon: np.ndarray) -> np.ndarray:
    from shapely import contains_xy

    return contains_xy(conus_land_clip_geometry().buffer(0.75, join_style=1), lon, lat)


def contour_polygon(contour: np.ndarray, lat: np.ndarray, lon: np.ndarray) -> Any | None:
    from shapely.geometry import Polygon

    coordinates = [grid_point_to_lon_lat(lat, lon, row, col) for row, col in contour]
    if len(coordinates) < 4:
        return None
    polygon = Polygon(coordinates)
    polygon = polygon if polygon.is_valid else polygon.buffer(0)
    return None if polygon.is_empty else polygon.simplify(0.08, preserve_topology=True)


def mask_to_features(mask: np.ndarray, lat: np.ndarray, lon: np.ndarray) -> list[dict[str, Any]]:
    from shapely.geometry import mapping
    from shapely.ops import unary_union
    from skimage import measure

    contours = measure.find_contours(clean_mask(mask).astype(float), 0.5)
    polygons = [
        polygon
        for contour in contours
        if (polygon := contour_polygon(contour, lat, lon)) is not None
    ]

    if not polygons:
        return []

    merged = unary_union(polygons)
    merged = smooth_and_clip_geometry(merged)
    if merged.is_empty:
        return []

    geometries = [merged] if merged.geom_type == "Polygon" else list(getattr(merged, "geoms", []))

    features = []
    for index, geometry in enumerate(geometries):
        if geometry.is_empty or geometry.area < 0.08:
            continue
        features.append(
            {
                "type": "Feature",
                "id": f"refs-tstm-{index}",
                "geometry": mapping(geometry),
                "properties": {
                    "outlookType": "categorical",
                    "probability": "TSTM",
                    "isSignificant": False,
                    "derivedFrom": "refs-auto-tstm",
                },
            }
        )
    return features
