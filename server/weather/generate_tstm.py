#!/usr/bin/env python
"""Generate editable TSTM GeoJSON polygons from SPC calibrated REFS thunder.

Input is a small JSON object on stdin. Output is a JSON response on stdout.
Uses the SPC calibrated thunder endpoint; returns empty features with warnings
when the SPC data is unavailable for the requested period.

Supported days: Day 1 (issuance→next 12Z) and Day 2 (12Z→12Z).
SPC periods: "full" (24h, primary), "4hr" and "1hr" (fallbacks).
Thresholds: core=0.30, support=0.10 (mirrored in client defaults).

Source: SPC_POST v3 ``refsct`` product (REFS calibrated thunder, the REFS-era
replacement for the retired HREFCT product).  Cycles run at 00/06/12/18Z with
forecast hours to +60.  Frame windows verified against live GRIB headers on
2026-12-14: ``1hr`` fNNN covers (NNN-1, NNN], ``4hr`` fNNN covers (NNN-4, NNN],
and ``full`` fNNN covers [NNN, next 12Z strictly after the frame start],
capped at run+60 (12Z-anchored blocks matching the SPC Day 1/Day 2 periods).
"""

from __future__ import annotations

import json
import math
import os
import sys
import warnings
from dataclasses import dataclass, replace
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import urlretrieve

os.environ.setdefault("MKL_THREADING_LAYER", "SEQUENTIAL")
import numpy as np


REFS_MAX_FORECAST_HOUR = 60
DEFAULT_DOMAIN = "conus"


def _env_int(*names: str, default: str) -> int:
    for name in names:
        value = os.environ.get(name)
        if value:
            return int(value)
    return int(default)


# Legacy TSTM_HREF_* names are still honoured so existing host env files keep
# working after the rename.
FORECAST_HOUR_STEP = max(1, _env_int("TSTM_REFS_HOUR_STEP", "TSTM_HREF_HOUR_STEP", default="3"))
MAX_FORECAST_HOURS = max(1, _env_int("TSTM_REFS_MAX_HOURS", "TSTM_HREF_MAX_HOURS", default="17"))
SPC_POST_BASE_URL = "https://nomads.ncep.noaa.gov/pub/data/nccf/com/spc_post/prod"
# SPC calibrated thunder periods in fallback order.  "full" (24h) is the
# primary source; "4hr" and "1hr" are shorter windows tried when "full"
# is not yet posted for the requested run.
SPC_THUNDER_PERIODS = ("full", "4hr", "1hr")

# Probability thresholds for the thunder mask.  Core (30%) identifies the
# high-confidence area; support (10%) connects core cells into contiguous
# regions.  Must stay in sync with TypeScript client fallbacks.
DEFAULT_THRESHOLDS = {
    "calibratedThunderCoreProbability": 0.30,
    "calibratedThunderSupportProbability": 0.10,
}


@dataclass(frozen=True)
class EffectiveWindow:
    start: datetime
    end: datetime
    refs_run: datetime
    forecast_hours: list[int]


@dataclass(frozen=True)
class SpcThunderSignal:
    values: np.ndarray
    template: Any
    run: datetime
    period: str
    forecast_hours: list[int]
    loaded_hours: list[int]
    urls: list[str]


def read_payload() -> dict[str, Any]:
    try:
        return json.loads(sys.stdin.read() or "{}")
    except json.JSONDecodeError as exc:
        raise ValueError("Request payload must be valid JSON.") from exc


def parse_iso_datetime(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        normalized = value.replace("Z", "+00:00")
        parsed = datetime.fromisoformat(normalized)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed.astimezone(timezone.utc)
    except ValueError:
        return None


def parse_cycle_date(value: str) -> datetime:
    return datetime.strptime(value, "%Y-%m-%d").replace(tzinfo=timezone.utc)


def parse_issuance_time(value: str | None) -> tuple[int, int]:
    if not value:
        return 6, 0
    if len(value) < 4:
        return 6, 0
    if not value[:4].isdigit():
        return 6, 0
    return int(value[:2]), int(value[2:4])


def previous_spc_cycle(value: datetime) -> datetime:
    """Floor a valid time to the most recent SPC REFS cycle (00/06/12/18Z)."""
    value = value.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
    return value.replace(hour=value.hour - (value.hour % 6))


def build_forecast_hours(start: datetime, end: datetime, run: datetime) -> list[int]:
    first_hour = max(1, math.floor((start - run).total_seconds() / 3600))
    last_hour = min(REFS_MAX_FORECAST_HOUR, math.ceil((end - run).total_seconds() / 3600))
    if last_hour < first_hour:
        return []
    forecast_hours = list(range(first_hour, last_hour + 1, FORECAST_HOUR_STEP))
    if last_hour not in forecast_hours:
        forecast_hours.append(last_hour)
    forecast_hours = sorted(set(forecast_hours))
    if len(forecast_hours) > MAX_FORECAST_HOURS:
        sampled_hours = forecast_hours[: max(0, MAX_FORECAST_HOURS - 1)]
        forecast_hours = sorted(set(sampled_hours + [last_hour]))
    return forecast_hours


def parse_cycle_run_override(payload: dict[str, Any]) -> datetime | None:
    cycle_run_raw = payload.get("cycleRun")
    if not isinstance(cycle_run_raw, str) or not cycle_run_raw:
        return None
    return parse_iso_datetime(cycle_run_raw)


def day1_window_bounds(
    cycle_start: datetime,
    issue_date: datetime | None,
    valid_date: datetime | None,
    issuance: tuple[int, int],
) -> tuple[datetime, datetime]:
    issue_hour, issue_minute = issuance
    start = valid_date or issue_date or cycle_start.replace(hour=issue_hour, minute=issue_minute)
    end = (cycle_start + timedelta(days=1)).replace(hour=12, minute=0)
    return start, end


def day2_window_bounds(cycle_start: datetime) -> tuple[datetime, datetime]:
    start = (cycle_start + timedelta(days=1)).replace(hour=12, minute=0)
    end = (cycle_start + timedelta(days=2)).replace(hour=12, minute=0)
    return start, end


def build_effective_window(payload: dict[str, Any]) -> EffectiveWindow:
    """Compute valid-time window and REFS run for Day 1 (→12Z) or Day 2 (12Z→12Z)."""
    day = int(payload.get("day", 0))
    if day not in (1, 2):
        raise ValueError("REFS-based TSTM generation is only available for Day 1 and Day 2.")

    cycle_start = parse_cycle_date(str(payload.get("cycleDate", "")))
    issue_date = parse_iso_datetime(payload.get("issueDate"))
    valid_date = parse_iso_datetime(payload.get("validDate"))
    issue_hour, issue_minute = parse_issuance_time(payload.get("issuanceTime"))
    override_run = parse_cycle_run_override(payload)

    if day == 1:
        start, end = day1_window_bounds(cycle_start, issue_date, valid_date, (issue_hour, issue_minute))
        refs_run = override_run or previous_spc_cycle(start)
    else:
        start, end = day2_window_bounds(cycle_start)
        refs_run = override_run or cycle_start.replace(hour=12, minute=0)

    forecast_hours = build_forecast_hours(start, end, refs_run)

    return EffectiveWindow(start=start, end=end, refs_run=refs_run, forecast_hours=forecast_hours)


def get_first_data_array(dataset: Any) -> Any | None:
    datasets = dataset if isinstance(dataset, list) else [dataset]
    arrays = (
        data_array
        for item in datasets
        for data_array in getattr(item, "data_vars", {}).values()
    )
    return next(
        (data_array for data_array in arrays if np.asarray(data_array.values).size > 0),
        None,
    )


def normalize_values(values: np.ndarray) -> np.ndarray:
    values = np.asarray(values, dtype=float)
    if values.ndim > 2:
        values = np.nanmax(values, axis=tuple(range(values.ndim - 2)))
    return values


def cache_root() -> Path:
    return Path(os.environ.get("HERBIE_DIR") or Path(__file__).resolve().parents[1] / "cache" / "herbie")


def configure_conda_grib_runtime() -> None:
    conda_root = Path(sys.executable).resolve().parent
    library_dir = conda_root / "Library"
    library_bin = library_dir / "bin"
    os.environ.setdefault("ECCODES_DIR", str(library_dir))
    if library_bin.exists():
        os.environ["PATH"] = f"{library_bin}{os.pathsep}{os.environ.get('PATH', '')}"
        if hasattr(os, "add_dll_directory"):
            os.add_dll_directory(str(library_bin))


def spc_thunder_url(run: datetime, forecast_hour: int, period: str) -> tuple[str, str]:
    date_part = run.strftime("%Y%m%d")
    hour_part = run.strftime("%H")
    filename = f"spc_post.t{hour_part}z.refsct_{period}.f{forecast_hour:03d}.grib2"
    url = f"{SPC_POST_BASE_URL}/spc_post.{date_part}/refsct/{filename}"
    return url, filename


def download_spc_thunder(run: datetime, forecast_hour: int, period: str) -> tuple[Path, str]:
    url, filename = spc_thunder_url(run, forecast_hour, period)
    destination = cache_root() / "spc_post" / run.strftime("%Y%m%d") / "refsct" / filename
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists() and destination.stat().st_size > 0:
        return destination, url
    try:
        print(f"downloading SPC calibrated thunder {period} f{forecast_hour:03d}: {url}", file=sys.stderr, flush=True)
        urlretrieve(url, destination)
    except (HTTPError, URLError, OSError):
        if destination.exists():
            destination.unlink()
        raise
    return destination, url


def open_spc_thunder(path: Path) -> Any:
    configure_conda_grib_runtime()
    import cfgrib

    datasets = cfgrib.open_datasets(path, backend_kwargs={"indexpath": "", "errors": "raise"})
    dataset = datasets[0] if isinstance(datasets, list) else datasets
    if "tstm" in getattr(dataset, "data_vars", {}):
        return dataset["tstm"].squeeze()
    data_array = get_first_data_array(dataset)
    if data_array is None:
        raise ValueError(f"No calibrated thunder field found in {path.name}.")
    return data_array.squeeze()


def load_spc_thunder_hour(run: datetime, forecast_hour: int, period: str) -> tuple[Any, str]:
    path, url = download_spc_thunder(run, forecast_hour, period)
    return open_spc_thunder(path), url


def data_array_valid_time(data_array: Any) -> datetime | None:
    if "valid_time" not in getattr(data_array, "coords", {}):
        return None
    try:
        return np.datetime64(data_array.coords["valid_time"].values).astype("datetime64[us]").astype(datetime).replace(
            tzinfo=timezone.utc
        )
    except Exception:
        return None


def spc_candidate_windows(window: EffectiveWindow) -> list[EffectiveWindow]:
    candidates: list[EffectiveWindow] = []
    # Fallback is the previous 6-hourly REFS cycle, whose frames have had
    # longer to post when the primary run is still incomplete.
    alternate = window.refs_run - timedelta(hours=6)
    for run in (window.refs_run, alternate):
        forecast_hours = build_forecast_hours(window.start, window.end, run)
        if forecast_hours:
            candidates.append(replace(window, refs_run=run, forecast_hours=forecast_hours))
    return candidates


def frame_end_hour(period: str, forecast_hour: int, run: datetime | None = None) -> int:
    """Last forecast hour covered by a frame, from its GRIB step range.

    ``full`` fNNN covers [NNN, next 12Z strictly after the frame start],
    capped at +60: a frame starting exactly at 12Z ends at the following
    12Z, so 12Z-cycle frames span 24h while 18Z-cycle Day 1 frames end at
    the next 12Z (+18).  ``4hr`` and ``1hr`` frames end at their labelled
    hour.  cfgrib reports ``valid_time`` at that end.
    """
    if period != "full":
        return forecast_hour
    if run is None:
        return min(forecast_hour + 24, REFS_MAX_FORECAST_HOUR)
    start = run + timedelta(hours=forecast_hour)
    block_end = start.replace(hour=12, minute=0, second=0, microsecond=0)
    if block_end <= start:
        block_end += timedelta(days=1)
    end_step = int((block_end - run).total_seconds() // 3600)
    return min(end_step, REFS_MAX_FORECAST_HOUR)


def load_spc_period_arrays(
    window: EffectiveWindow,
    period: str,
    hours: list[int],
) -> tuple[list[np.ndarray], list[int], list[str], Any | None]:
    arrays: list[np.ndarray] = []
    matched_hours: list[int] = []
    urls: list[str] = []
    template = None
    for forecast_hour in hours:
        expected_valid_time = window.refs_run + timedelta(
            hours=frame_end_hour(period, forecast_hour, window.refs_run)
        )
        try:
            data_array, url = load_spc_thunder_hour(window.refs_run, forecast_hour, period)
        except (HTTPError, URLError, OSError, ValueError) as exc:
            print(
                f"SPC calibrated thunder miss: run={window.refs_run:%Y-%m-%d %HZ} "
                f"period={period} f{forecast_hour:03d} {type(exc).__name__}: {exc}",
                file=sys.stderr,
                flush=True,
            )
            continue
        valid_time = data_array_valid_time(data_array)
        print(
            f"[tstm:spc] checked SPC calibrated thunder: run={window.refs_run:%Y-%m-%d %HZ} "
            f"period={period} f{forecast_hour:03d} "
            f"grib_valid={valid_time.isoformat() if valid_time else 'unknown'} "
            f"expected_valid={expected_valid_time.isoformat()}",
            file=sys.stderr,
            flush=True,
        )
        if valid_time is not None and abs((valid_time - expected_valid_time).total_seconds()) > 3600:
            continue
        if template is None:
            template = data_array
        arrays.append(normalize_values(np.asarray(data_array.values)))
        matched_hours.append(forecast_hour)
        urls.append(url)
        if period == "full":
            break
    return arrays, matched_hours, urls, template


def fetch_spc_period_for_window(window: EffectiveWindow, period: str) -> SpcThunderSignal | None:
    end_hour = window.forecast_hours[-1]
    start_hour = window.forecast_hours[0]
    arrays, matched_hours, urls, template = load_spc_period_arrays(
        window,
        period,
        spc_period_hours(end_hour, period, start_hour),
    )
    if arrays and template is not None:
        print(
            f"matched SPC calibrated thunder: run={window.refs_run:%Y-%m-%d %HZ}, "
            f"period={period}, hours={matched_hours}",
            file=sys.stderr,
            flush=True,
        )
        return SpcThunderSignal(
            values=combine_spc_arrays(arrays),
            template=template,
            run=window.refs_run,
            period=period,
            forecast_hours=[end_hour],
            loaded_hours=matched_hours,
            urls=urls,
        )
    return None


def spc_period_hours(end_hour: int, period: str, start_hour: int | None = None) -> list[int]:
    """Candidate forecast hours for a period.

    ``full`` frames are labelled by window start, so the primary candidate is
    the frame ending at ``end_hour`` (``end_hour - 24``, clamped at 0 for
    windows shorter than 24h such as Day 1 from an 18Z cycle), with the frame
    starting at the window start as fallback.  ``4hr`` keeps the preserved
    two-frame cover of the last 8 hours; other periods use the end frame.
    """
    if period == "full":
        candidates = [max(0, end_hour - 24)]
        if start_hour is not None:
            fallback = min(max(0, start_hour), REFS_MAX_FORECAST_HOUR)
            if fallback not in candidates:
                candidates.append(fallback)
        return candidates
    if period == "4hr":
        return sorted({max(1, end_hour - 3), end_hour})
    return [end_hour]


def completeness_checked_hours(period: str, end_hour: int, matched_hours: list[int]) -> list[int]:
    """Forecast hours that must match for ingestion completeness.

    The ``full`` product is a single 24h accumulation GRIB, and the loader stops
    after the first successful frame.  Shorter periods may require every candidate
    frame listed by :func:`spc_period_hours`.
    """
    if period == "full":
        return matched_hours
    return spc_period_hours(end_hour, period)


def combine_spc_arrays(arrays: list[np.ndarray]) -> np.ndarray:
    stacked = np.stack(arrays)
    if np.all(np.isnan(stacked)):
        return np.full(stacked.shape[1:], np.nan)
    return np.nanmax(stacked, axis=0)


def fetch_spc_calibrated_thunder(window: EffectiveWindow) -> tuple[SpcThunderSignal | None, list[str]]:
    warnings: list[str] = []
    candidates = spc_candidate_windows(window)
    if not candidates:
        return None, warnings

    attempts = (
        (candidate, fetch_spc_period_for_window(candidate, period))
        for period in SPC_THUNDER_PERIODS
        for candidate in candidates
    )
    for candidate, signal in attempts:
        if signal is None:
            continue
        if candidate.refs_run != window.refs_run:
            warnings.append(
                f"Latest SPC calibrated thunder run was incomplete; used "
                f"{candidate.refs_run:%Y-%m-%d %HZ} instead."
            )
        return signal, warnings

    warnings.append("No SPC calibrated REFS thunder field was available for the requested period.")
    return None, warnings


def as_probability(values: np.ndarray) -> np.ndarray:
    values = np.asarray(values, dtype=float)
    finite = values[np.isfinite(values)]
    maximum = float(np.max(finite)) if finite.size else 0.0
    return values / 100.0 if maximum > 1 else values


def finite_threshold(values: np.ndarray, threshold: float) -> np.ndarray:
    values = np.asarray(values, dtype=float)
    return np.isfinite(values) & (values >= threshold)


def finite_greater_than(values: np.ndarray, threshold: float) -> np.ndarray:
    values = np.asarray(values, dtype=float)
    return np.isfinite(values) & (values > threshold)


def calibrated_thunder_mask(
    probability: np.ndarray,
    clip_mask: np.ndarray | None = None,
    lat: np.ndarray | None = None,
    lon: np.ndarray | None = None,
) -> np.ndarray:
    """Boolean thunder mask from calibrated probability via smoothing + morphology."""
    from skimage import filters, measure, morphology

    values = np.nan_to_num(np.asarray(probability, dtype=float), nan=0.0)
    smoothed = filters.gaussian(values, sigma=1.0, preserve_range=True)
    support = finite_threshold(smoothed, DEFAULT_THRESHOLDS["calibratedThunderSupportProbability"])
    if clip_mask is not None:
        support &= clip_mask
    core = finite_greater_than(smoothed, DEFAULT_THRESHOLDS["calibratedThunderCoreProbability"]) & support
    if not np.any(core):
        return np.zeros(values.shape, dtype=bool)

    labels = measure.label(support, connectivity=2)
    keep_labels = np.unique(labels[core])
    keep_labels = keep_labels[keep_labels != 0]
    if keep_labels.size == 0:
        return core

    mask = np.isin(labels, keep_labels)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", FutureWarning)
        mask = morphology.closing(mask, morphology.disk(3))
        mask = morphology.remove_small_holes(mask, 64)
        mask = morphology.remove_small_objects(mask, 12)
    if lat is not None and lon is not None:
        log_calibrated_thunder_components({
            "raw_probability": values, "smoothed_probability": smoothed,
            "support": support, "core": core, "mask": mask, "lat": lat, "lon": lon,
        })
    return mask


def log_calibrated_thunder_components(fields: dict[str, np.ndarray]) -> None:
    from skimage import measure

    raw = fields["raw_probability"]
    smoothed = fields["smoothed_probability"]
    support, core, mask = fields["support"], fields["core"], fields["mask"]
    lat, lon = fields["lat"], fields["lon"]
    finite = raw[np.isfinite(raw)]
    if finite.size:
        pcts = np.nanpercentile(finite, [50, 75, 90, 95, 99])
        print(
            f"[tstm:spc] calibrated thunder stats "
            f"shape={raw.shape} lat={float(np.nanmin(lat)):.2f}..{float(np.nanmax(lat)):.2f} "
            f"lon={float(np.nanmin(lon)):.2f}..{float(np.nanmax(lon)):.2f} "
            f"min={float(np.nanmin(finite)):.3f} max={float(np.nanmax(finite)):.3f} "
            f"p50/p75/p90/p95/p99={','.join(f'{v:.3f}' for v in pcts)}",
            file=sys.stderr, flush=True,
        )
    labels = measure.label(support, connectivity=2)
    print(
        f"[tstm:spc] calibrated thunder mask "
        f"support_cells={int(np.count_nonzero(support))} "
        f"core_cells={int(np.count_nonzero(core))} "
        f"kept_cells={int(np.count_nonzero(mask))} "
        f"support_components={int(labels.max())}",
        file=sys.stderr, flush=True,
    )
    for label in range(1, labels.max() + 1):
        comp = labels == label
        n = int(np.count_nonzero(comp))
        if n < 5:
            continue
        print(
            f"[tstm:spc] component id={label} kept={str(bool(np.any(mask & comp))).lower()} "
            f"cells={n} bounds=({float(np.nanmin(lon[comp])):.2f},"
            f"{float(np.nanmin(lat[comp])):.2f},{float(np.nanmax(lon[comp])):.2f},"
            f"{float(np.nanmax(lat[comp])):.2f}) "
            f"raw_max={float(np.nanmax(raw[comp])):.3f} "
            f"smooth_max={float(np.nanmax(smoothed[comp])):.3f}",
            file=sys.stderr, flush=True,
        )


def get_coordinate(template: Any, names: tuple[str, ...]) -> np.ndarray | None:
    direct = next((getattr(template, name) for name in names if hasattr(template, name)), None)
    if direct is not None:
        return np.asarray(direct.values)
    coords = getattr(template, "coords", {})
    match = next((coords[name] for name in names if name in coords), None)
    return None if match is None else np.asarray(match.values)


def get_lat_lon(template: Any) -> tuple[np.ndarray, np.ndarray]:
    if template is None:
        raise ValueError("No REFS template grid is available.")
    lat = get_coordinate(template, ("latitude", "lat"))
    lon = get_coordinate(template, ("longitude", "lon"))
    if lat is None or lon is None:
        raise ValueError("Unable to locate latitude/longitude coordinates in REFS data.")

    if lon.max() > 180:
        lon = ((lon + 180) % 360) - 180
    return lat, lon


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


def _build_completeness(
    ingestion_mode: bool,
    window: EffectiveWindow,
    features: list[dict[str, Any]],
    ctx: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """Build completeness metadata for ingestion mode, or None.

    *ctx* may contain ``matched_hours`` (list[int]) and ``warnings`` (list[str]).
    """
    if not ingestion_mode:
        return None
    ctx = ctx or {}
    checked = window.forecast_hours
    matched = ctx.get("matched_hours", [])
    missing = sorted(set(checked) - set(matched))
    return {
        "complete": len(features) > 0 and not missing,
        "checkedHours": checked,
        "matchedHours": matched,
        "missingHours": missing,
        "warnings": ctx.get("warnings", []),
    }


def build_response(payload: dict[str, Any], ingestion_mode: bool = False) -> dict[str, Any]:
    window = build_effective_window(payload)
    warnings: list[str] = []
    features: list[dict[str, Any]] = []
    matched_hours: list[int] = []
    sources: dict[str, dict[str, Any] | None] = {}
    response_window = window
    calibrated_thunder: SpcThunderSignal | None = None

    if not window.forecast_hours:
        warnings.append("The effective outlook window does not overlap REFS forecast hours 0-60.")
    else:
        print(
            f"effective window {window.start.isoformat()} to {window.end.isoformat()} "
            f"from REFS run {window.refs_run.isoformat()} using hours {window.forecast_hours}",
            file=sys.stderr,
            flush=True,
        )

        calibrated_thunder, spc_warnings = fetch_spc_calibrated_thunder(window)
        warnings.extend(spc_warnings)
        if calibrated_thunder is not None:
            lat, lon = get_lat_lon(calibrated_thunder.template)
            probability = as_probability(calibrated_thunder.values)
            final_mask = calibrated_thunder_mask(probability, grid_near_land_mask(lat, lon), lat, lon)
            features = mask_to_features(final_mask, lat, lon)
            matched_hours = calibrated_thunder.loaded_hours
            response_window = replace(
                window,
                refs_run=calibrated_thunder.run,
                forecast_hours=calibrated_thunder.forecast_hours,
            )
            sources = {
                "calibratedThunder": {
                    "product": f"spc_refsct_{calibrated_thunder.period}",
                    "search": "tstm",
                    "run": calibrated_thunder.run.isoformat().replace("+00:00", "Z"),
                    "period": calibrated_thunder.period,
                    "forecastHours": ",".join(str(hour) for hour in calibrated_thunder.forecast_hours),
                    "url": calibrated_thunder.urls[0],
                },
            }

    response = response_payload(response_window, features, warnings, sources)
    completeness_window = window
    if calibrated_thunder is not None:
        end_hour = response_window.forecast_hours[-1]
        checked_hours = completeness_checked_hours(
            calibrated_thunder.period,
            end_hour,
            matched_hours,
        )
        completeness_window = replace(response_window, forecast_hours=checked_hours)
    completeness = _build_completeness(
        ingestion_mode, completeness_window, features,
        {"matched_hours": matched_hours, "warnings": warnings},
    )
    if completeness is not None:
        response["completeness"] = completeness
    return response


def response_payload(
    window: EffectiveWindow,
    features: list[dict[str, Any]],
    warnings: list[str],
    sources: dict[str, dict[str, Any] | None],
) -> dict[str, Any]:
    return {
        "features": features,
        "run": window.refs_run.isoformat().replace("+00:00", "Z"),
        "domain": DEFAULT_DOMAIN,
        "forecastHours": window.forecast_hours,
        "effectiveStart": window.start.isoformat().replace("+00:00", "Z"),
        "effectiveEnd": window.end.isoformat().replace("+00:00", "Z"),
        "thresholds": DEFAULT_THRESHOLDS,
        "warnings": warnings,
        "sources": sources,
        "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    }


def parse_args() -> tuple[dict[str, Any], bool]:
    """Parse CLI arguments and stdin payload.

    Returns (payload, ingestion_mode).  ``--ingestion-mode`` enables the
    extended completeness metadata in the JSON output.
    """
    ingestion_mode = "--ingestion-mode" in sys.argv
    payload = read_payload()
    return payload, ingestion_mode


def main() -> int:
    try:
        payload, ingestion_mode = parse_args()
        print(json.dumps(build_response(payload, ingestion_mode=ingestion_mode)))
        return 0
    except Exception as exc:
        print(str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
